-- Source candidate only; do not apply remotely without approval.
ALTER TABLE ai_requests ADD COLUMN delivery_protocol TEXT NOT NULL DEFAULT 'legacy' CHECK(delivery_protocol IN ('legacy','visible-v1'));
CREATE TABLE ai_display_events(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL,request_id TEXT NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('displayed','not_displayed','fill_failed','confirmation_failed')),
 reason TEXT NOT NULL CHECK(reason IN ('visible_candidate','verified_editor','recovered_visible','reply_closed','context_changed','panel_hidden','candidate_unavailable','render_timeout','user_cancelled','generation_error','fill_rejected','confirmation_error')),
 surface TEXT NOT NULL CHECK(surface IN ('inline','editor','sidepanel','none')),
 quota_source TEXT NOT NULL CHECK(quota_source IN ('subscription','free','paid','unknown')),
 consumed_at_report INTEGER NOT NULL CHECK(consumed_at_report IN (0,1)),
 created_at INTEGER NOT NULL,
 UNIQUE(user_id,request_id,event_type,reason,surface),
 FOREIGN KEY(user_id,request_id) REFERENCES ai_requests(user_id,request_id) ON DELETE CASCADE
);
CREATE INDEX ai_display_events_time_idx ON ai_display_events(created_at DESC,id DESC);
CREATE INDEX ai_display_events_user_time_idx ON ai_display_events(user_id,created_at DESC,id DESC);

ALTER TABLE ai_requests ADD COLUMN undisplayed_release_ref TEXT;
CREATE UNIQUE INDEX ai_requests_undisplayed_release_ref_idx ON ai_requests(undisplayed_release_ref) WHERE undisplayed_release_ref IS NOT NULL;
