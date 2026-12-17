export const migration018 = {
  name: "018_artist_tags_and_similarity_index",
  up: (db: any) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS artist_tags (
        artist_norm TEXT NOT NULL,
        tag_norm TEXT NOT NULL,
        tag_name TEXT NOT NULL,
        weight REAL NOT NULL,
        source TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY(artist_norm, tag_norm)
      );

      CREATE INDEX IF NOT EXISTS idx_artist_tags_artist
        ON artist_tags(artist_norm, weight DESC);

      CREATE INDEX IF NOT EXISTS idx_artist_tags_tag
        ON artist_tags(tag_norm);

      CREATE TABLE IF NOT EXISTS artist_enrichment_state (
        artist_norm TEXT PRIMARY KEY,
        similarities_fetched_at INTEGER,
        tags_fetched_at INTEGER,
        tags_source TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_artist_similarities_target
        ON artist_similarities(target_artist_norm, match_score DESC);
    `);
  },
  down: `
    DROP INDEX IF EXISTS idx_artist_similarities_target;
    DROP TABLE IF EXISTS artist_enrichment_state;
    DROP INDEX IF EXISTS idx_artist_tags_tag;
    DROP INDEX IF EXISTS idx_artist_tags_artist;
    DROP TABLE IF EXISTS artist_tags;
  `,
};
