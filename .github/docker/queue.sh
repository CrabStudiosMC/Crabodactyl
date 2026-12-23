#!/bin/ash
while [ "$DB_CONNECTION" = setup ] && [ ! -f /app/var/setup/database.enc ]; do
  sleep 2
done

exec /usr/local/bin/php /app/artisan queue:work --queue=high,standard,low --sleep=3 --tries=3
