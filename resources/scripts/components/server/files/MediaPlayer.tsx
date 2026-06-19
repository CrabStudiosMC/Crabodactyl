import { MusicNote } from '@gravity-ui/icons';
import { useCallback, useEffect, useRef, useState } from 'react';

// Brand accent (matches --color-brand in tailwind.css) used for the played
// portion of the seek/volume bars and other highlights.
const BRAND = '#ea6227';

const RATES = [1, 1.25, 1.5, 2, 0.5];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

// mm:ss, or h:mm:ss once we cross an hour. Guards against NaN/Infinity which
// the media element reports before metadata has loaded.
const formatTime = (input: number): string => {
    const seconds = Number.isFinite(input) && input > 0 ? Math.floor(input) : 0;
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const ss = String(s).padStart(2, '0');
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    return `${m}:${ss}`;
};

type IconProps = { className?: string };

const PlayIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} fill='currentColor' aria-hidden>
        <path d='M7 4.5v15a1 1 0 0 0 1.5.87l12-7.5a1 1 0 0 0 0-1.74l-12-7.5A1 1 0 0 0 7 4.5Z' />
    </svg>
);

const PauseIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} fill='currentColor' aria-hidden>
        <rect x='6' y='4.5' width='4' height='15' rx='1.3' />
        <rect x='14' y='4.5' width='4' height='15' rx='1.3' />
    </svg>
);

const SpeakerPath = () => <path d='M11 5 6.2 9H3a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3.2l4.8 4z' fill='currentColor' />;

const VolumeHighIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} aria-hidden>
        <SpeakerPath />
        <path
            d='M15.5 8.8a4.5 4.5 0 0 1 0 6.4'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            strokeLinecap='round'
        />
        <path d='M18 6a8 8 0 0 1 0 12' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
);

const VolumeLowIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} aria-hidden>
        <SpeakerPath />
        <path
            d='M15.5 8.8a4.5 4.5 0 0 1 0 6.4'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            strokeLinecap='round'
        />
    </svg>
);

const VolumeMuteIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} aria-hidden>
        <SpeakerPath />
        <path d='M16 9.5l5 5M21 9.5l-5 5' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
);

const FullscreenIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden>
        <path
            d='M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4'
            strokeLinecap='round'
        />
    </svg>
);

const FullscreenExitIcon = ({ className }: IconProps) => (
    <svg viewBox='0 0 24 24' className={className} fill='none' stroke='currentColor' strokeWidth='1.8' aria-hidden>
        <path
            d='M9 4v4a1 1 0 0 1-1 1H4M15 4v4a1 1 0 0 0 1 1h4M9 20v-4a1 1 0 0 0-1-1H4M15 20v-4a1 1 0 0 1 1-1h4'
            strokeLinecap='round'
        />
    </svg>
);

interface IconButtonProps {
    label: string;
    onClick: () => void;
    children: React.ReactNode;
}

const IconButton = ({ label, onClick, children }: IconButtonProps) => (
    <button
        type='button'
        aria-label={label}
        title={label}
        onClick={onClick}
        className='flex h-9 w-9 flex-none items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer'
    >
        {children}
    </button>
);

interface Props {
    src: string;
    type: 'video' | 'audio';
    name: string;
}

const MediaPlayer = ({ src, type, name }: Props) => {
    const mediaRef = useRef<HTMLMediaElement | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastVolume = useRef(1);

    const [playing, setPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    const [rate, setRate] = useState(1);
    const [waiting, setWaiting] = useState(false);
    const [errored, setErrored] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [scrubbing, setScrubbing] = useState(false);
    const [volDragging, setVolDragging] = useState(false);
    const [hoverFraction, setHoverFraction] = useState<number | null>(null);

    // Attach to either <video> or <audio>; both extend HTMLMediaElement.
    const setMediaRef = useCallback((el: HTMLMediaElement | null) => {
        mediaRef.current = el;
    }, []);

    const showControlsTemporarily = useCallback(() => {
        setControlsVisible(true);
        if (hideTimer.current) clearTimeout(hideTimer.current);
        if (type === 'video') {
            hideTimer.current = setTimeout(() => {
                if (mediaRef.current && !mediaRef.current.paused) setControlsVisible(false);
            }, 2600);
        }
    }, [type]);

    useEffect(() => {
        const onFsChange = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
        document.addEventListener('fullscreenchange', onFsChange);
        return () => {
            document.removeEventListener('fullscreenchange', onFsChange);
            if (hideTimer.current) clearTimeout(hideTimer.current);
        };
    }, []);

    const togglePlay = useCallback(() => {
        const el = mediaRef.current;
        if (!el) return;
        if (el.paused) el.play().catch(() => undefined);
        else el.pause();
    }, []);

    const setVol = useCallback((value: number) => {
        const el = mediaRef.current;
        if (!el) return;
        const next = clamp(value, 0, 1);
        el.volume = next;
        el.muted = next === 0;
    }, []);

    const toggleMute = useCallback(() => {
        const el = mediaRef.current;
        if (!el) return;
        if (el.muted || el.volume === 0) {
            el.muted = false;
            el.volume = lastVolume.current || 0.5;
        } else {
            lastVolume.current = el.volume;
            el.muted = true;
        }
    }, []);

    const toggleFullscreen = useCallback(() => {
        const c = containerRef.current;
        if (!c) return;
        if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
        else c.requestFullscreen?.().catch(() => undefined);
    }, []);

    const cycleRate = () => {
        const el = mediaRef.current;
        if (!el) return;
        const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1;
        el.playbackRate = next;
        setRate(next);
    };

    const seekToFraction = useCallback(
        (fraction: number) => {
            const el = mediaRef.current;
            if (!el || !duration) return;
            const t = clamp(fraction, 0, 1) * duration;
            el.currentTime = t;
            setCurrentTime(t);
        },
        [duration],
    );

    const fractionFromEvent = (e: React.PointerEvent<HTMLElement>): number => {
        const rect = e.currentTarget.getBoundingClientRect();
        return clamp((e.clientX - rect.left) / rect.width, 0, 1);
    };

    const onSeekDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setScrubbing(true);
        seekToFraction(fractionFromEvent(e));
    };
    const onSeekMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const fraction = fractionFromEvent(e);
        setHoverFraction(fraction);
        if (scrubbing) seekToFraction(fraction);
    };
    const onSeekUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!scrubbing) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setScrubbing(false);
    };

    const onVolDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setVolDragging(true);
        setVol(fractionFromEvent(e));
    };
    const onVolMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (volDragging) setVol(fractionFromEvent(e));
    };
    const onVolUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!volDragging) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setVolDragging(false);
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const el = mediaRef.current;
        if (!el) return;
        switch (e.key) {
            case ' ':
            case 'k':
                e.preventDefault();
                togglePlay();
                break;
            case 'ArrowLeft':
                e.preventDefault();
                el.currentTime = clamp(el.currentTime - 5, 0, duration || el.duration || 0);
                break;
            case 'ArrowRight':
                e.preventDefault();
                el.currentTime = clamp(el.currentTime + 5, 0, duration || el.duration || 0);
                break;
            case 'ArrowUp':
                e.preventDefault();
                setVol(el.volume + 0.1);
                break;
            case 'ArrowDown':
                e.preventDefault();
                setVol(el.volume - 0.1);
                break;
            case 'm':
                toggleMute();
                break;
            case 'f':
                if (type === 'video') toggleFullscreen();
                break;
            default:
                return;
        }
        showControlsTemporarily();
    };

    // ----- media element event handlers -----
    const onLoadedMetadata = () => {
        const el = mediaRef.current;
        if (el) setDuration(el.duration);
    };
    const onTimeUpdate = () => {
        const el = mediaRef.current;
        if (el && !scrubbing) setCurrentTime(el.currentTime);
    };
    const onProgress = () => {
        const el = mediaRef.current;
        if (!el || !el.buffered.length) return;
        try {
            setBufferedEnd(el.buffered.end(el.buffered.length - 1));
        } catch {
            /* buffered ranges can throw if not yet available */
        }
    };
    const onVolumeChange = () => {
        const el = mediaRef.current;
        if (!el) return;
        setVolume(el.volume);
        setMuted(el.muted || el.volume === 0);
        if (el.volume > 0 && !el.muted) lastVolume.current = el.volume;
    };
    const onPlay = () => {
        setPlaying(true);
        showControlsTemporarily();
    };
    const onPause = () => {
        setPlaying(false);
        setControlsVisible(true);
        if (hideTimer.current) clearTimeout(hideTimer.current);
    };
    const onEnded = () => {
        setPlaying(false);
        setControlsVisible(true);
    };

    const playedPct = duration > 0 ? (currentTime / duration) * 100 : 0;
    const bufferedPct = duration > 0 ? clamp((bufferedEnd / duration) * 100, 0, 100) : 0;
    const volumePct = (muted ? 0 : volume) * 100;

    const VolumeIcon = muted || volume === 0 ? VolumeMuteIcon : volume < 0.5 ? VolumeLowIcon : VolumeHighIcon;

    const mediaEventProps = {
        ref: setMediaRef,
        src,
        onLoadedMetadata,
        onDurationChange: onLoadedMetadata,
        onTimeUpdate,
        onProgress,
        onVolumeChange,
        onPlay,
        onPause,
        onEnded,
        onWaiting: () => setWaiting(true),
        onPlaying: () => setWaiting(false),
        onCanPlay: () => setWaiting(false),
        onError: () => setErrored(true),
    };

    const renderControls = (withFullscreen: boolean) => (
        <div className='flex flex-col gap-2'>
            {/* Seek bar */}
            <div
                className='group/seek relative flex h-4 cursor-pointer items-center touch-none'
                onPointerDown={onSeekDown}
                onPointerMove={onSeekMove}
                onPointerUp={onSeekUp}
                onPointerLeave={() => setHoverFraction(null)}
            >
                <div className='absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-white/15'>
                    <div className='absolute inset-y-0 left-0 bg-white/25' style={{ width: `${bufferedPct}%` }} />
                    <div className='absolute inset-y-0 left-0' style={{ width: `${playedPct}%`, background: BRAND }} />
                </div>
                <div
                    className='absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/seek:opacity-100'
                    style={{ left: `${playedPct}%`, top: '50%' }}
                />
                {hoverFraction !== null && duration > 0 && (
                    <div
                        className='pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-white tabular-nums'
                        style={{ left: `${hoverFraction * 100}%` }}
                    >
                        {formatTime(hoverFraction * duration)}
                    </div>
                )}
            </div>

            {/* Control row */}
            <div className='flex items-center gap-2'>
                <IconButton label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
                    {playing ? <PauseIcon className='h-5 w-5' /> : <PlayIcon className='h-5 w-5' />}
                </IconButton>
                <span className='select-none text-xs tabular-nums text-zinc-300'>
                    {formatTime(currentTime)} <span className='text-zinc-500'>/ {formatTime(duration)}</span>
                </span>

                <div className='flex-1' />

                <div className='flex items-center gap-1.5'>
                    <IconButton label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                        <VolumeIcon className='h-5 w-5' />
                    </IconButton>
                    <div
                        className='relative flex h-4 w-16 cursor-pointer items-center touch-none'
                        onPointerDown={onVolDown}
                        onPointerMove={onVolMove}
                        onPointerUp={onVolUp}
                    >
                        <div className='absolute inset-x-0 h-1 rounded-full bg-white/20'>
                            <div
                                className='absolute inset-y-0 left-0 rounded-full'
                                style={{ width: `${volumePct}%`, background: BRAND }}
                            />
                        </div>
                        <div
                            className='absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow'
                            style={{ left: `${volumePct}%`, top: '50%' }}
                        />
                    </div>
                </div>

                <button
                    type='button'
                    onClick={cycleRate}
                    title='Playback speed'
                    className='flex h-9 min-w-9 flex-none items-center justify-center rounded-lg px-2 text-xs font-semibold text-zinc-200 tabular-nums transition-colors hover:bg-white/10 hover:text-white cursor-pointer'
                >
                    {rate}x
                </button>

                {withFullscreen && (
                    <IconButton label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>
                        {isFullscreen ? (
                            <FullscreenExitIcon className='h-5 w-5' />
                        ) : (
                            <FullscreenIcon className='h-5 w-5' />
                        )}
                    </IconButton>
                )}
            </div>
        </div>
    );

    if (type === 'audio') {
        return (
            <div
                ref={containerRef}
                tabIndex={0}
                onKeyDown={onKeyDown}
                className='w-full select-none rounded-xl border border-white/10 p-5 outline-none'
                style={{ background: 'linear-gradient(160deg, rgba(234,98,39,0.12) 0%, rgba(0,0,0,0.25) 60%)' }}
            >
                <audio {...mediaEventProps} />
                <div className='mb-5 flex items-center gap-4'>
                    <div
                        className='flex h-16 w-16 flex-none items-center justify-center rounded-xl text-white shadow-lg'
                        style={{ background: 'var(--color-brand-grad, #ea6227)' }}
                    >
                        <MusicNote width={28} height={28} />
                    </div>
                    <div className='min-w-0'>
                        <p className='truncate font-semibold text-zinc-100'>{name}</p>
                        <p className='text-xs text-zinc-400'>
                            {errored ? 'Unable to play this file' : playing ? 'Now playing' : 'Paused'}
                        </p>
                    </div>
                </div>
                {renderControls(false)}
            </div>
        );
    }

    return (
        <div
            ref={containerRef}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onPointerMove={showControlsTemporarily}
            className={`group relative w-full select-none overflow-hidden rounded-xl bg-black outline-none ${
                !controlsVisible && playing ? 'cursor-none' : ''
            }`}
        >
            <video
                {...mediaEventProps}
                onClick={togglePlay}
                playsInline
                className='block max-h-[78vh] w-full bg-black'
            />

            {!playing && !waiting && !errored && (
                <button
                    type='button'
                    aria-label='Play'
                    onClick={togglePlay}
                    className='absolute inset-0 flex items-center justify-center'
                >
                    <span className='flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-sm transition-transform hover:scale-105'>
                        <PlayIcon className='h-7 w-7 translate-x-0.5' />
                    </span>
                </button>
            )}

            {waiting && !errored && (
                <div className='pointer-events-none absolute inset-0 flex items-center justify-center'>
                    <span className='h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-white' />
                </div>
            )}

            {errored && (
                <div className='absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/70 p-4 text-center'>
                    <p className='text-sm text-zinc-100'>This file can&apos;t be played in your browser.</p>
                    <p className='text-xs text-zinc-400'>Try downloading it instead.</p>
                </div>
            )}

            <div
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 pb-3 pt-10 transition-opacity duration-200 ${
                    controlsVisible || !playing ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
            >
                {renderControls(true)}
            </div>
        </div>
    );
};

export default MediaPlayer;
