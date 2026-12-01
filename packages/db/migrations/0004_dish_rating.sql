CREATE TABLE "dishes"."rating" (
	"dish_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"score" smallint,
	"fed_up_until" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rating_dish_id_user_id_pk" PRIMARY KEY("dish_id","user_id"),
	CONSTRAINT "rating_score_range" CHECK ("dishes"."rating"."score" between 0 and 10)
);
--> statement-breakpoint
ALTER TABLE "dishes"."rating" ADD CONSTRAINT "rating_dish_id_dish_id_fk" FOREIGN KEY ("dish_id") REFERENCES "dishes"."dish"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dishes"."rating" ADD CONSTRAINT "rating_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;