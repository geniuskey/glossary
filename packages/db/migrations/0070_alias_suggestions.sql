CREATE TABLE "alias_suggestions" (
	"term_id" uuid PRIMARY KEY NOT NULL,
	"name_key" text NOT NULL,
	"generator_version" integer DEFAULT 1 NOT NULL,
	"pending" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rejected" text[] DEFAULT array[]::text[] NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alias_suggestions_positive_generator" CHECK ("alias_suggestions"."generator_version" > 0)
);
--> statement-breakpoint
ALTER TABLE "alias_suggestions" ADD CONSTRAINT "alias_suggestions_term_id_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."terms"("id") ON DELETE cascade ON UPDATE no action;