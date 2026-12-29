// The upgrades undone, in a database without decks: a phone that still has the old tables (tests only).
export const TO_VERSION_8 = `PRAGMA foreign_keys = OFF;
DROP TABLE deck;
CREATE TABLE deck (
    deck_id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id       INT           NOT NULL REFERENCES app_user(user_id),
    subject_id      INT           NOT NULL REFERENCES subject(subject_id),
    source_deck_id  INT           REFERENCES deck(deck_id) ON DELETE SET NULL,
    name            VARCHAR(100)  NOT NULL,
    description     VARCHAR(300),
    visibility      VARCHAR(12)   NOT NULL DEFAULT 'private'
                    CHECK (visibility IN ('private','section','institution')),
    is_hidden       INTEGER       NOT NULL DEFAULT 0,
    is_deleted      INTEGER       NOT NULL DEFAULT 0,
    author_name     TEXT,
    created_at      TEXT     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT     NOT NULL DEFAULT CURRENT_TIMESTAMP
);
PRAGMA foreign_keys = ON;
PRAGMA user_version = 8;`;
export const TO_VERSION_7 = `${TO_VERSION_8} ALTER TABLE question DROP COLUMN review_card_id; PRAGMA user_version = 7;`;
export const TO_VERSION_6 = `${TO_VERSION_7} ALTER TABLE card DROP COLUMN image_id; ALTER TABLE card DROP COLUMN image_zones;
ALTER TABLE card ADD COLUMN image_url VARCHAR(255); PRAGMA user_version = 6;`;
export const TO_VERSION_5 = `${TO_VERSION_6} ALTER TABLE attempt DROP COLUMN paused_at; ALTER TABLE attempt DROP COLUMN started_here;
PRAGMA user_version = 5;`;
export const TO_VERSION_4 = `${TO_VERSION_5} ALTER TABLE pending_change DROP COLUMN user_id; ALTER TABLE pending_change DROP COLUMN institution_id;
PRAGMA user_version = 4;`;
export const TO_VERSION_3 = `${TO_VERSION_4} ALTER TABLE deck DROP COLUMN author_name; PRAGMA user_version = 3;`;
export const TO_VERSION_2 = `${TO_VERSION_3}
ALTER TABLE pending_change DROP COLUMN rejected_reason; ALTER TABLE sync_log DROP COLUMN cursor; PRAGMA user_version = 2;`;
