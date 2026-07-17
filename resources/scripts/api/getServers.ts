// Modified by Crabodactyl.
import http, { PaginatedResult, getPaginationSet } from '@/api/http';
import { Server, rawDataToServerObject } from '@/api/server/getServer';

interface QueryParams {
    query?: string;
    page?: number;
    type?: string;
    view?: 'summary';
    perPage?: number;
}

export default ({ query, perPage, ...params }: QueryParams): Promise<PaginatedResult<Server>> => {
    return new Promise((resolve, reject) => {
        http.get('/api/client', {
            params: {
                'filter[*]': query,
                ...(perPage === undefined ? {} : { per_page: perPage }),
                ...params,
            },
        })
            .then(({ data }) =>
                resolve({
                    items: (data.data || []).map((datum: any) => rawDataToServerObject(datum)),
                    pagination: getPaginationSet(data.meta.pagination),
                }),
            )
            .catch(reject);
    });
};
