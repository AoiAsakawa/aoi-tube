// This is a centralized place to connect to the database, and hold a reference to it.
// Other packages can share this reference.  This package would also be a place to add any kind of
// persistence-related convenience methods or migrations.

package data

import (
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"

	"github.com/aoiasakawa/aoitube/utils"
	log "github.com/sirupsen/logrus"
)

const (
	schemaVersion = 7
)

var (
	_db        *sql.DB
	_datastore *Datastore
)

// GetDatabase will return the shared instance of the actual database.
func GetDatabase() *sql.DB {
	return _db
}

// GetStore will return the shared instance of the read/write datastore.
func GetStore() *Datastore {
	return _datastore
}

// SetupPersistence will open the datastore and make it available.
func SetupPersistence(file string) error {
	// Allow support for in-memory databases for tests.

	var db *sql.DB

	if file == ":memory:" {
		inMemoryDb, err := sql.Open("sqlite3", file)
		if err != nil {
			log.Fatal(err.Error())
		}
		db = inMemoryDb
	} else {
		// Create empty DB file if it doesn't exist.
		if !utils.DoesFileExists(file) {
			log.Traceln("Creating new database at", file)

			_, err := os.Create(file) //nolint:gosec
			if err != nil {
				log.Fatal(err.Error())
			}
		}

		// Build a properly URI-escaped DSN without deprecated cache=shared so
		// every connection inherits WAL, NORMAL sync, busy timeout, and an 8 MiB
		// page cache budget.
		absPath, absErr := filepath.Abs(file)
		if absErr != nil {
			absPath = file
		}
		fileURI := url.URL{Scheme: "file", Path: filepath.ToSlash(absPath)}
		dsn := fileURI.String() + "?_journal_mode=WAL&_synchronous=NORMAL&_busy_timeout=5000&_cache_size=-8192"

		onDiskDb, err := sql.Open("sqlite3", dsn)
		if err != nil {
			return err
		}
		db = onDiskDb
		db.SetMaxOpenConns(1)
		db.SetMaxIdleConns(1)
		db.SetConnMaxLifetime(0)

		if err := db.Ping(); err != nil {
			_ = db.Close()
			return fmt.Errorf("ping sqlite database: %w", err)
		}
	}
	_db = db

	// Enforce SQLite runtime pragmas and log errors rather than ignoring them.
	if _, err := db.Exec("pragma temp_store = memory"); err != nil {
		log.Warnln("sqlite: failed to set temp_store=memory:", err)
	}
	if file != ":memory:" {
		if _, err := db.Exec("pragma wal_checkpoint(PASSIVE)"); err != nil {
			log.Warnln("sqlite: boot passive wal_checkpoint failed:", err)
		}
	}

	createWebhooksTable()
	createUsersTable(db)
	createAccessTokenTable(db)
	CreateDonationsTable(db)
	CreateWalletTable(db)

	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS config (
		"key" string NOT NULL PRIMARY KEY,
		"value" TEXT
	);`); err != nil {
		return err
	}

	var version int
	err := db.QueryRow("SELECT value FROM config WHERE key='version'").
		Scan(&version)
	if err != nil {
		if err != sql.ErrNoRows {
			return err
		}

		// fresh database: initialize it with the current schema version
		_, err := db.Exec("INSERT INTO config(key, value) VALUES(?, ?)", "version", schemaVersion)
		if err != nil {
			return err
		}
		version = schemaVersion
	}

	// is database from a newer Owncast version?
	if version > schemaVersion {
		return fmt.Errorf("incompatible database version %d (versions up to %d are supported)",
			version, schemaVersion)
	}

	// is database schema outdated?
	if version < schemaVersion {
		if err := migrateDatabaseSchema(db, version, schemaVersion); err != nil {
			return err
		}
	}

	_datastore = &Datastore{}
	_datastore.Setup()

	// Scheduled database backups are driven from the core package (see
	// core/backup.go), which can also offload them to S3 — a dependency the
	// data package can't take without an import cycle.

	return nil
}
