#!/bin/sh
# The application checks its schema with MIG-Ace before it opens its port, as a real one does.
export MIGACE_PASSWORD="$BOOKSHOP_DB_PASSWORD"
java -cp '/app/lib/*:/app/release:/app/check' Starts "$BOOKSHOP_DB_URL" "$BOOKSHOP_DB_USER" || exit 1
exec /app/node /app/shop.mjs
