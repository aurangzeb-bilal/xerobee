-- Bearer keys cannot be converted to signing keys, so existing keys are removed.
DELETE FROM "api_keys";--> statement-breakpoint
DROP INDEX "api_keys_hash_idx";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "prefix";--> statement-breakpoint
ALTER TABLE "api_keys" DROP COLUMN "key_hash";