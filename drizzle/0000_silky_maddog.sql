CREATE TYPE "public"."access_level" AS ENUM('read', 'write', 'manage');--> statement-breakpoint
CREATE TYPE "public"."destruction_status" AS ENUM('proposed', 'approved_internal', 'approved_client', 'executed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('in_place', 'on_loan', 'missing', 'damaged', 'restituted', 'destroyed');--> statement-breakpoint
CREATE TYPE "public"."event_action" AS ENUM('created', 'updated', 'metadata_changed', 'moved', 'copied', 'consulted', 'lent', 'returned', 'request_created', 'request_approved', 'request_rejected', 'piece_received', 'piece_filed', 'piece_withdrawn', 'folder_completed', 'restituted', 'destruction_proposed', 'destruction_approved', 'destroyed', 'incident_reported', 'incident_resolved');--> statement-breakpoint
CREATE TYPE "public"."field_data_type" AS ENUM('text', 'number', 'date', 'boolean', 'select', 'multiselect');--> statement-breakpoint
CREATE TYPE "public"."final_action" AS ENUM('destroy', 'keep_forever', 'review');--> statement-breakpoint
CREATE TYPE "public"."incident_status" AS ENUM('open', 'investigating', 'resolved', 'closed_unresolved');--> statement-breakpoint
CREATE TYPE "public"."incident_type" AS ENUM('lost', 'damaged_water', 'damaged_fire', 'damaged_pests', 'damaged_other', 'found_again');--> statement-breakpoint
CREATE TYPE "public"."inventory_result" AS ENUM('found', 'misplaced', 'missing', 'unexpected');--> statement-breakpoint
CREATE TYPE "public"."node_kind" AS ENUM('standard', 'virtual', 'transit');--> statement-breakpoint
CREATE TYPE "public"."node_status" AS ENUM('active', 'lost', 'damaged', 'restituted', 'destroyed');--> statement-breakpoint
CREATE TYPE "public"."org_status" AS ENUM('active', 'left');--> statement-breakpoint
CREATE TYPE "public"."piece_status" AS ENUM('missing', 'received', 'filed', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('pending', 'approved', 'rejected', 'delivered', 'returned', 'closed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."request_type" AS ENUM('copy', 'original', 'loan', 'destruction', 'transfer', 'restitution');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'archivist', 'viewer');--> statement-breakpoint
CREATE TABLE "classification_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organisation_id" uuid,
	"parent_id" uuid,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "destruction_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"status" "destruction_status" DEFAULT 'proposed' NOT NULL,
	"proposed_by" uuid NOT NULL,
	"proposed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"client_approver_name" text,
	"client_approved_at" timestamp with time zone,
	"executed_by" uuid,
	"executed_at" timestamp with time zone,
	"method" text,
	"provider" text,
	"pv_number" text,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "destruction_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"retention_until_snapshot" timestamp with time zone,
	"excluded" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text
);
--> statement-breakpoint
CREATE TABLE "document_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid,
	"node_id" uuid,
	"piece_id" uuid,
	"action" "event_action" NOT NULL,
	"actor_id" uuid,
	"request_id" uuid,
	"from_node_id" uuid,
	"to_node_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"type" "request_type" NOT NULL,
	"status" "request_status" DEFAULT 'pending' NOT NULL,
	"document_id" uuid,
	"organisation_id" uuid,
	"requested_by" uuid NOT NULL,
	"handled_by" uuid,
	"reason" text,
	"target_node_id" uuid,
	"due_at" timestamp with time zone,
	"visitor_name" text,
	"visitor_organisation" text,
	"consulted_from" timestamp with time zone,
	"consulted_until" timestamp with time zone,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "document_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"node_id" uuid NOT NULL,
	"classification_id" uuid,
	"document_type_id" uuid NOT NULL,
	"cote" text NOT NULL,
	"series" text,
	"number" integer,
	"title" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_complete" boolean DEFAULT false NOT NULL,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"legal_hold_reason" text,
	"document_date" timestamp with time zone,
	"retention_until" timestamp with time zone,
	"status" "document_status" DEFAULT 'in_place' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dossier_pieces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"required_piece_id" uuid,
	"label" text NOT NULL,
	"is_discharge" boolean DEFAULT false NOT NULL,
	"status" "piece_status" DEFAULT 'missing' NOT NULL,
	"held_at_node_id" uuid,
	"received_at" timestamp with time zone,
	"received_by" uuid,
	"filed_at" timestamp with time zone,
	"filed_by" uuid,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_handled_by" uuid,
	"withdrawn_to_name" text,
	"withdrawn_to_relation" text,
	"discharge_piece_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"type" "incident_type" NOT NULL,
	"status" "incident_status" DEFAULT 'open' NOT NULL,
	"node_id" uuid,
	"document_id" uuid,
	"inventory_check_id" uuid,
	"reported_by" uuid NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"description" text,
	"resolution" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"client_notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "inventory_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campaign" text NOT NULL,
	"node_id" uuid NOT NULL,
	"document_id" uuid,
	"scanned_code" text,
	"result" "inventory_result" NOT NULL,
	"checked_by" uuid NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "level_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"depth" integer NOT NULL,
	"can_hold_documents" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "metadata_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_type_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"data_type" "field_data_type" NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"options" jsonb,
	"position" integer DEFAULT 0 NOT NULL,
	"searchable" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"parent_id" uuid,
	"level_type_id" uuid NOT NULL,
	"organisation_id" uuid,
	"kind" "node_kind" DEFAULT 'standard' NOT NULL,
	"status" "node_status" DEFAULT 'active' NOT NULL,
	"cote" text NOT NULL,
	"qr_code" text,
	"label" text,
	"path" text NOT NULL,
	"capacity" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_internal" boolean DEFAULT false NOT NULL,
	"status" "org_status" DEFAULT 'active' NOT NULL,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"node_id" uuid,
	"document_id" uuid,
	"handed_over_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "required_pieces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_type_id" uuid NOT NULL,
	"label" text NOT NULL,
	"mandatory" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retention_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_type_id" uuid NOT NULL,
	"keep_years" integer NOT NULL,
	"final_action" "final_action" DEFAULT 'review' NOT NULL,
	"legal_basis" text
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"plan" text DEFAULT 'free' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "user_organisation_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"organisation_id" uuid NOT NULL,
	"level" "access_level" DEFAULT 'read' NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"role" "user_role" DEFAULT 'viewer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "classification_nodes" ADD CONSTRAINT "classification_nodes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classification_nodes" ADD CONSTRAINT "classification_nodes_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classification_nodes" ADD CONSTRAINT "classification_nodes_parent_id_classification_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."classification_nodes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_batches" ADD CONSTRAINT "destruction_batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_batches" ADD CONSTRAINT "destruction_batches_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_batches" ADD CONSTRAINT "destruction_batches_proposed_by_users_id_fk" FOREIGN KEY ("proposed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_batches" ADD CONSTRAINT "destruction_batches_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_batches" ADD CONSTRAINT "destruction_batches_executed_by_users_id_fk" FOREIGN KEY ("executed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_items" ADD CONSTRAINT "destruction_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_items" ADD CONSTRAINT "destruction_items_batch_id_destruction_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."destruction_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destruction_items" ADD CONSTRAINT "destruction_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_piece_id_dossier_pieces_id_fk" FOREIGN KEY ("piece_id") REFERENCES "public"."dossier_pieces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_request_id_document_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."document_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_from_node_id_nodes_id_fk" FOREIGN KEY ("from_node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_events" ADD CONSTRAINT "document_events_to_node_id_nodes_id_fk" FOREIGN KEY ("to_node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_target_node_id_nodes_id_fk" FOREIGN KEY ("target_node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_types" ADD CONSTRAINT "document_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_classification_id_classification_nodes_id_fk" FOREIGN KEY ("classification_id") REFERENCES "public"."classification_nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_document_type_id_document_types_id_fk" FOREIGN KEY ("document_type_id") REFERENCES "public"."document_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_required_piece_id_required_pieces_id_fk" FOREIGN KEY ("required_piece_id") REFERENCES "public"."required_pieces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_held_at_node_id_nodes_id_fk" FOREIGN KEY ("held_at_node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_filed_by_users_id_fk" FOREIGN KEY ("filed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_withdrawn_handled_by_users_id_fk" FOREIGN KEY ("withdrawn_handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier_pieces" ADD CONSTRAINT "dossier_pieces_discharge_piece_id_dossier_pieces_id_fk" FOREIGN KEY ("discharge_piece_id") REFERENCES "public"."dossier_pieces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_inventory_check_id_inventory_checks_id_fk" FOREIGN KEY ("inventory_check_id") REFERENCES "public"."inventory_checks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_reported_by_users_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_checks" ADD CONSTRAINT "inventory_checks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_checks" ADD CONSTRAINT "inventory_checks_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_checks" ADD CONSTRAINT "inventory_checks_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_checks" ADD CONSTRAINT "inventory_checks_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "level_types" ADD CONSTRAINT "level_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata_fields" ADD CONSTRAINT "metadata_fields_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata_fields" ADD CONSTRAINT "metadata_fields_document_type_id_document_types_id_fk" FOREIGN KEY ("document_type_id") REFERENCES "public"."document_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_parent_id_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."nodes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_level_type_id_level_types_id_fk" FOREIGN KEY ("level_type_id") REFERENCES "public"."level_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organisations" ADD CONSTRAINT "organisations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_request_id_document_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."document_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_node_id_nodes_id_fk" FOREIGN KEY ("node_id") REFERENCES "public"."nodes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "required_pieces" ADD CONSTRAINT "required_pieces_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "required_pieces" ADD CONSTRAINT "required_pieces_document_type_id_document_types_id_fk" FOREIGN KEY ("document_type_id") REFERENCES "public"."document_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retention_rules" ADD CONSTRAINT "retention_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retention_rules" ADD CONSTRAINT "retention_rules_document_type_id_document_types_id_fk" FOREIGN KEY ("document_type_id") REFERENCES "public"."document_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_organisation_access" ADD CONSTRAINT "user_organisation_access_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_organisation_access" ADD CONSTRAINT "user_organisation_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_organisation_access" ADD CONSTRAINT "user_organisation_access_organisation_id_organisations_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_organisation_access" ADD CONSTRAINT "user_organisation_access_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "classification_tenant_code_uq" ON "classification_nodes" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "classification_parent_idx" ON "classification_nodes" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "classification_path_idx" ON "classification_nodes" USING btree ("path");--> statement-breakpoint
CREATE UNIQUE INDEX "destruction_pv_uq" ON "destruction_batches" USING btree ("tenant_id","pv_number");--> statement-breakpoint
CREATE INDEX "destruction_org_status_idx" ON "destruction_batches" USING btree ("organisation_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "destruction_items_batch_doc_uq" ON "destruction_items" USING btree ("batch_id","document_id");--> statement-breakpoint
CREATE INDEX "events_document_time_idx" ON "document_events" USING btree ("document_id","occurred_at");--> statement-breakpoint
CREATE INDEX "events_node_time_idx" ON "document_events" USING btree ("node_id","occurred_at");--> statement-breakpoint
CREATE INDEX "events_tenant_time_idx" ON "document_events" USING btree ("tenant_id","occurred_at");--> statement-breakpoint
CREATE INDEX "requests_document_idx" ON "document_requests" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "requests_org_idx" ON "document_requests" USING btree ("organisation_id");--> statement-breakpoint
CREATE INDEX "requests_tenant_status_idx" ON "document_requests" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "document_types_tenant_name_uq" ON "document_types" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_tenant_cote_uq" ON "documents" USING btree ("tenant_id","cote");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_series_number_uq" ON "documents" USING btree ("tenant_id","series","number") WHERE "documents"."number" is not null;--> statement-breakpoint
CREATE INDEX "documents_node_idx" ON "documents" USING btree ("node_id");--> statement-breakpoint
CREATE INDEX "documents_org_idx" ON "documents" USING btree ("organisation_id");--> statement-breakpoint
CREATE INDEX "documents_classification_idx" ON "documents" USING btree ("classification_id");--> statement-breakpoint
CREATE INDEX "documents_retention_idx" ON "documents" USING btree ("tenant_id","retention_until");--> statement-breakpoint
CREATE INDEX "documents_metadata_gin" ON "documents" USING gin ("metadata");--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_pieces_required_uq" ON "dossier_pieces" USING btree ("document_id","required_piece_id") WHERE "dossier_pieces"."required_piece_id" is not null;--> statement-breakpoint
CREATE INDEX "dossier_pieces_status_idx" ON "dossier_pieces" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "dossier_pieces_document_idx" ON "dossier_pieces" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "incidents_tenant_status_idx" ON "incidents" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "incidents_node_idx" ON "incidents" USING btree ("node_id");--> statement-breakpoint
CREATE INDEX "incidents_document_idx" ON "incidents" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "inventory_campaign_idx" ON "inventory_checks" USING btree ("tenant_id","campaign");--> statement-breakpoint
CREATE INDEX "inventory_document_idx" ON "inventory_checks" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "level_types_tenant_depth_uq" ON "level_types" USING btree ("tenant_id","depth");--> statement-breakpoint
CREATE UNIQUE INDEX "metadata_fields_type_key_uq" ON "metadata_fields" USING btree ("document_type_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "nodes_tenant_cote_uq" ON "nodes" USING btree ("tenant_id","cote");--> statement-breakpoint
CREATE UNIQUE INDEX "nodes_qr_uq" ON "nodes" USING btree ("qr_code");--> statement-breakpoint
CREATE INDEX "nodes_parent_idx" ON "nodes" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "nodes_path_idx" ON "nodes" USING btree ("path");--> statement-breakpoint
CREATE INDEX "nodes_org_idx" ON "nodes" USING btree ("organisation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organisations_tenant_name_uq" ON "organisations" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE INDEX "request_items_request_idx" ON "request_items" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "required_pieces_type_label_uq" ON "required_pieces" USING btree ("document_type_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "retention_rules_type_uq" ON "retention_rules" USING btree ("document_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uoa_user_org_uq" ON "user_organisation_access" USING btree ("user_id","organisation_id");--> statement-breakpoint
CREATE INDEX "uoa_org_idx" ON "user_organisation_access" USING btree ("organisation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_tenant_email_uq" ON "users" USING btree ("tenant_id","email");