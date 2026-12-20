CREATE TABLE `audit_logs` (
	`id_audit_log` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`before` text,
	`after` text,
	`metadata` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `audit_logs_user_created_idx` ON `audit_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `beans` (
	`id_bean` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`roastery` text,
	`origin` text,
	`process` text,
	`tasting_notes` text,
	`roast_date` text,
	`initial_weight_g` real NOT NULL,
	`remaining_weight_g` real NOT NULL,
	`status` text DEFAULT 'active',
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "beans_weights_non_negative" CHECK("beans"."initial_weight_g" >= 0 and "beans"."remaining_weight_g" >= 0)
);
--> statement-breakpoint
CREATE INDEX `beans_user_id_idx` ON `beans` (`user_id`);--> statement-breakpoint
CREATE TABLE `brew_logs` (
	`id_brew_log` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`recipe_id` text,
	`bean_id` text,
	`grinder_id` text,
	`dose_g` real NOT NULL,
	`water_g` real NOT NULL,
	`ice_g` real DEFAULT 0,
	`grind_setting` text,
	`actual_time_sec` integer,
	`rating` real,
	`taste_balance` integer,
	`notes` text,
	`brewed_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id_recipe`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bean_id`) REFERENCES `beans`(`id_bean`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`grinder_id`) REFERENCES `grinders`(`id_grinder`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "brew_logs_rating_check" CHECK("brew_logs"."rating" is null or ("brew_logs"."rating" >= 1 and "brew_logs"."rating" <= 5)),
	CONSTRAINT "brew_logs_taste_check" CHECK("brew_logs"."taste_balance" is null or ("brew_logs"."taste_balance" >= -2 and "brew_logs"."taste_balance" <= 2))
);
--> statement-breakpoint
CREATE INDEX `brew_logs_user_id_idx` ON `brew_logs` (`user_id`);--> statement-breakpoint
CREATE INDEX `brew_logs_brewed_at_idx` ON `brew_logs` (`brewed_at`);--> statement-breakpoint
CREATE TABLE `files` (
	`id_file` text PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`kind` text NOT NULL,
	`object_key` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "files_size_non_negative" CHECK("files"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_object_key_unique` ON `files` (`object_key`);--> statement-breakpoint
CREATE INDEX `files_entity_idx` ON `files` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `files_entity_kind_idx` ON `files` (`entity_type`,`entity_id`,`kind`);--> statement-breakpoint
CREATE TABLE `grinders` (
	`id_grinder` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`burr_type` text,
	`setting_unit` text DEFAULT 'click',
	`is_primary` integer DEFAULT false,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "grinders_burr_type_check" CHECK("grinders"."burr_type" in ('conical','flat')),
	CONSTRAINT "grinders_setting_unit_check" CHECK("grinders"."setting_unit" in ('click','rotation','dial','micron'))
);
--> statement-breakpoint
CREATE INDEX `grinders_user_id_idx` ON `grinders` (`user_id`);--> statement-breakpoint
CREATE TABLE `recipe_steps` (
	`id_recipe_step` text PRIMARY KEY NOT NULL,
	`recipe_id` text NOT NULL,
	`step_order` integer NOT NULL,
	`label` text NOT NULL,
	`start_sec` integer NOT NULL,
	`end_sec` integer NOT NULL,
	`target_water_g` real NOT NULL,
	`note` text,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id_recipe`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `recipe_steps_recipe_id_idx` ON `recipe_steps` (`recipe_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_steps_recipe_order_uq` ON `recipe_steps` (`recipe_id`,`step_order`);--> statement-breakpoint
CREATE TABLE `recipes` (
	`id_recipe` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`grinder_id` text,
	`title` text NOT NULL,
	`brew_mode` text NOT NULL,
	`dose_g` real NOT NULL,
	`water_g` real NOT NULL,
	`ice_g` real DEFAULT 0,
	`water_temp_c` integer,
	`grind_label` text,
	`grind_setting` text,
	`dripper` text DEFAULT 'Hario V60',
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grinder_id`) REFERENCES `grinders`(`id_grinder`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "recipes_brew_mode_check" CHECK("recipes"."brew_mode" in ('hot','ice'))
);
--> statement-breakpoint
CREATE INDEX `recipes_user_id_idx` ON `recipes` (`user_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id_session` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id_user` text PRIMARY KEY NOT NULL,
	`google_sub` text NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`created_by` text,
	`updated_by` text,
	`deleted_by` text,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deleted_by`) REFERENCES `users`(`id_user`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_sub_unique` ON `users` (`google_sub`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);