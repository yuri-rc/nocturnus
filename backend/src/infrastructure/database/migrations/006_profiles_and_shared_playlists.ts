export const migration006 = {
  name: "006_profiles_and_shared_playlists",
  up: (db: any) => {
    const userCols = db.pragma("table_info(users)") as any[];
    if (!userCols.some((c: any) => c.name === "color")) {
      db.exec("ALTER TABLE users ADD COLUMN color TEXT;");
    }
    db.exec(
      "UPDATE users SET color = '#521A41' WHERE id = 'IIOBkClq89zH' AND (color IS NULL OR color = '');",
    );
    db.exec(
      "UPDATE users SET color = '#521A41' WHERE color IS NULL OR color = '';",
    );

    const playlistCols = db.pragma("table_info(playlists)") as any[];
    if (!playlistCols.some((c: any) => c.name === "is_shared")) {
      db.exec(
        "ALTER TABLE playlists ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0;",
      );
    }
  },
  down: `
    SELECT 1;
  `,
};
