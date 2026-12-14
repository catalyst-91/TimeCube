use crate::schedule::Cue;
use rusqlite::{params, Connection, OptionalExtension, Result};
use std::path::Path;
pub struct Library { db: Connection }
impl Library {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA foreign_keys=ON;
          CREATE TABLE IF NOT EXISTS shows(id TEXT PRIMARY KEY, title TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS cues(show_id TEXT NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
            position INTEGER NOT NULL, cue_id TEXT NOT NULL, duration_ms INTEGER NOT NULL CHECK(duration_ms>=0),
            fixed_start_ms INTEGER CHECK(fixed_start_ms>=0), PRIMARY KEY(show_id,position), UNIQUE(show_id,cue_id));
          CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);")?;
        Ok(Self { db })
    }
    pub fn load_workspace(&self) -> Result<Option<String>> {
        self.db
            .query_row("SELECT payload FROM workspace WHERE id=1", [], |row| row.get(0))
            .optional()
    }

    pub fn save_workspace(&self, payload: &str) -> Result<()> {
        self.db.execute(
            "INSERT INTO workspace(id,payload) VALUES(1,?1)
             ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
            [payload],
        )?;
        Ok(())
    }

    pub fn save(&mut self, id: &str, title: &str, cues: &[Cue]) -> Result<()> {
        let tx = self.db.transaction()?;
        tx.execute("INSERT INTO shows(id,title) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET title=excluded.title", params![id,title])?;
        tx.execute("DELETE FROM cues WHERE show_id=?1", [id])?;
        for (position,cue) in cues.iter().enumerate() {
            tx.execute("INSERT INTO cues VALUES(?1,?2,?3,?4,?5)", params![id,position as i64,cue.id,cue.duration_ms,cue.fixed_start_ms])?;
        }
        tx.commit()
    }
    pub fn list(&self) -> Result<Vec<(String,String)>> {
        let mut stmt = self.db.prepare("SELECT id,title FROM shows ORDER BY title COLLATE NOCASE,id")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?,r.get(1)?)))?;
        rows.collect()
    }
    pub fn load(&self,id:&str) -> Result<(String,Vec<Cue>)> {
        let title = self.db.query_row("SELECT title FROM shows WHERE id=?1",[id],|r|r.get(0))?;
        let mut stmt = self.db.prepare("SELECT cue_id,duration_ms,fixed_start_ms FROM cues WHERE show_id=?1 ORDER BY position")?;
        let rows = stmt.query_map([id],|r|Ok(Cue{id:r.get(0)?,duration_ms:r.get(1)?,fixed_start_ms:r.get(2)?}))?;
        Ok((title,rows.collect::<Result<Vec<_>>>()?))
    }
}
#[cfg(test)] mod tests {
    use super::*;
    #[test]
    fn workspace_write_replaces_previous_draft() {
        let lib = Library::open(":memory:").unwrap();
        assert_eq!(lib.load_workspace().unwrap(), None);
        lib.save_workspace("first").unwrap();
        lib.save_workspace("second").unwrap();
        assert_eq!(lib.load_workspace().unwrap().as_deref(), Some("second"));
    }

    #[test] fn round_trip_and_rollback() {
        let mut lib=Library::open(":memory:").unwrap();
        let cue=Cue{id:"a".into(),duration_ms:5000,fixed_start_ms:Some(100)};
        lib.save("show","Original",&[cue.clone()]).unwrap();
        assert_eq!(lib.load("show").unwrap(),("Original".into(),vec![cue.clone()]));
        assert!(lib.save("show","Broken",&[cue.clone(),cue.clone()]).is_err());
        assert_eq!(lib.load("show").unwrap().0,"Original");
        assert_eq!(lib.list().unwrap().len(),1);
    }
}
