-- Restaurant AI assistant conversations (idempotent).

CREATE TABLE IF NOT EXISTS pops_ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES pops_branches(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New conversation',
  locale text NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS pops_ai_conversations_org_user_idx
  ON pops_ai_conversations (organization_id, user_id);

CREATE TABLE IF NOT EXISTS pops_ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES pops_ai_conversations(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  tool_trace_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pops_ai_messages_conversation_idx
  ON pops_ai_messages (conversation_id, created_at);

CREATE INDEX IF NOT EXISTS pops_ai_messages_org_idx
  ON pops_ai_messages (organization_id);
