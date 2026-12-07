CREATE INDEX artworks_source ON artworks(source);

CREATE INDEX knowledge_domain ON knowledge_entries(domain);

CREATE INDEX records_updated ON records(updated_at DESC);

CREATE TABLE analysis_requests(id TEXT PRIMARY KEY,status TEXT NOT NULL,result TEXT,error TEXT,updated_at TEXT NOT NULL);

CREATE TABLE artists(id TEXT PRIMARY KEY,name TEXT NOT NULL,data TEXT NOT NULL);

CREATE VIRTUAL TABLE artwork_search USING fts5(id UNINDEXED,words,tokenize='unicode61');

CREATE TABLE 'artwork_search_config'(k PRIMARY KEY, v) WITHOUT ROWID;

CREATE TABLE 'artwork_search_content'(id INTEGER PRIMARY KEY, c0, c1);

CREATE TABLE 'artwork_search_data'(id INTEGER PRIMARY KEY, block BLOB);

CREATE TABLE 'artwork_search_docsize'(id INTEGER PRIMARY KEY, sz BLOB);

CREATE TABLE 'artwork_search_idx'(segid, term, pgno, PRIMARY KEY(segid, term)) WITHOUT ROWID;

CREATE TABLE artworks(id TEXT PRIMARY KEY,title TEXT NOT NULL,artist TEXT NOT NULL,source TEXT NOT NULL,domains TEXT NOT NULL DEFAULT '[]',data TEXT NOT NULL,local_image TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);

CREATE TABLE assets(id TEXT PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,path TEXT NOT NULL,sha256 TEXT NOT NULL,bytes INTEGER NOT NULL,analysis TEXT,created_at TEXT NOT NULL);

CREATE TABLE knowledge_entries(id TEXT PRIMARY KEY,title TEXT NOT NULL,domain TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL);

CREATE VIRTUAL TABLE knowledge_search USING fts5(id UNINDEXED,title,topics,aliases,body,tokenize='unicode61 remove_diacritics 2');

CREATE TABLE 'knowledge_search_config'(k PRIMARY KEY, v) WITHOUT ROWID;

CREATE TABLE 'knowledge_search_content'(id INTEGER PRIMARY KEY, c0, c1, c2, c3, c4);

CREATE TABLE 'knowledge_search_data'(id INTEGER PRIMARY KEY, block BLOB);

CREATE TABLE 'knowledge_search_docsize'(id INTEGER PRIMARY KEY, sz BLOB);

CREATE TABLE 'knowledge_search_idx'(segid, term, pgno, PRIMARY KEY(segid, term)) WITHOUT ROWID;

CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);

CREATE TABLE profiles(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);

CREATE TABLE records(id TEXT PRIMARY KEY,title TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);

CREATE TABLE remote_cache(id TEXT PRIMARY KEY,source TEXT NOT NULL,data TEXT NOT NULL,expires_at TEXT NOT NULL);

CREATE TABLE sources(id TEXT PRIMARY KEY,data TEXT NOT NULL);

CREATE TABLE vocabulary(id TEXT PRIMARY KEY,source TEXT NOT NULL,label TEXT NOT NULL,data TEXT NOT NULL);
