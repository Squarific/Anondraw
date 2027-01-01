"use strict";

var crypto = require("crypto");
var fs = require("fs");
var path = require("path");

var MIGRATION_TABLE = "schema_migrations";
var LOCK_NAME = "anondraw_schema_migrations";
var LOCK_TIMEOUT_SECONDS = 30;

var CREATE_MIGRATION_TABLE_SQL =
	"CREATE TABLE IF NOT EXISTS " + MIGRATION_TABLE + " (" +
	"filename VARCHAR(255) NOT NULL," +
	"checksum CHAR(64) NOT NULL," +
	"applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP," +
	"PRIMARY KEY (filename)" +
	") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";

function normalizeSql(text) {
	return String(text)
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n");
}

function computeChecksum(text) {
	return crypto.createHash("sha256").update(normalizeSql(text), "utf8").digest("hex");
}

function resolveMigrationsDir() {
	var candidates = [
		process.env.ANONDRAW_MIGRATIONS_DIR,
		path.resolve(__dirname, "../../../../data/migrations"),
		path.resolve(__dirname, "../../../data/migrations")
	];
	for (var k = 0; k < candidates.length; k++) {
		var candidate = candidates[k];
		if (!candidate) continue;
		try {
			if (fs.statSync(candidate).isDirectory()) return path.resolve(candidate);
		} catch (e) {}
	}
	return path.resolve(__dirname, "../../../../data/migrations");
}

function loadMigrationFiles(migrationsDir) {
	var dir = migrationsDir || resolveMigrationsDir();
	var entries = fs.readdirSync(dir).filter(function (name) {
		return /\.sql$/i.test(name) && fs.statSync(path.join(dir, name)).isFile();
	}).sort();
	var files = [];
	for (var k = 0; k < entries.length; k++) {
		var filename = entries[k];
		var fullPath = path.join(dir, filename);
		var sql = fs.readFileSync(fullPath, "utf8");
		files.push({
			filename: filename,
			path: fullPath,
			sql: sql,
			checksum: computeChecksum(sql)
		});
	}
	return files;
}

function query(connection, sql, values) {
	return new Promise(function (resolve, reject) {
		function callback(err, results) {
			if (err) reject(err);
			else resolve(results);
		}
		try {
			if (values === undefined) connection.query(sql, callback);
			else connection.query(sql, values, callback);
		} catch (err) {
			reject(err);
		}
	});
}

async function migrationTableExists(connection) {
	var rows = await query(
		connection,
		"SELECT COUNT(*) AS count FROM information_schema.TABLES " +
		"WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
		[MIGRATION_TABLE]
	);
	return !!(rows && rows[0] && Number(rows[0].count) > 0);
}

async function ensureMigrationTable(connection) {
	await query(connection, CREATE_MIGRATION_TABLE_SQL);
}

async function loadAppliedMigrations(connection) {
	var rows = await query(connection, "SELECT filename, checksum FROM " + MIGRATION_TABLE);
	var applied = new Map();
	if (!rows) return applied;
	for (var k = 0; k < rows.length; k++) {
		applied.set(String(rows[k].filename), String(rows[k].checksum || "").toLowerCase());
	}
	return applied;
}

async function acquireLock(connection) {
	var rows = await query(connection, "SELECT GET_LOCK(?, ?) AS acquired", [LOCK_NAME, LOCK_TIMEOUT_SECONDS]);
	if (!rows || !rows[0] || Number(rows[0].acquired) !== 1) {
		throw new Error("Could not acquire database migration lock; another migration may be running.");
	}
}

async function releaseLock(connection) {
	try {
		await query(connection, "SELECT RELEASE_LOCK(?) AS released", [LOCK_NAME]);
	} catch (e) {
		// The lock is also released when the connection closes.
	}
}

function inspectMigrations(files, applied, warn) {
	var pending = [];
	var localNames = new Set();
	for (var k = 0; k < files.length; k++) {
		var file = files[k];
		localNames.add(file.filename);
		if (applied.has(file.filename)) {
			if (applied.get(file.filename) !== file.checksum) {
				throw new Error(
					"Checksum mismatch for already-applied migration " + file.filename +
					" (database: " + applied.get(file.filename) + ", local: " + file.checksum +
					"). Refusing to continue; restore the original migration or repair schema_migrations manually."
				);
			}
		} else {
			pending.push(file);
		}
	}
	for (var filename of applied.keys()) {
		if (!localNames.has(filename) && typeof warn === "function") {
			warn("[migrations][warn] Database records an applied migration that is not present locally: " + filename);
		}
	}
	return pending;
}

function selectBaselineFiles(files, through) {
	if (!through) return files.slice();
	var index = -1;
	for (var k = 0; k < files.length; k++) {
		if (files[k].filename === through) {
			index = k;
			break;
		}
	}
	if (index === -1) {
		throw new Error("Unknown migration filename for --through: " + through);
	}
	return files.slice(0, index + 1);
}

function buildInsertSql(count) {
	var placeholders = [];
	for (var k = 0; k < count; k++) placeholders.push("(?, ?)");
	return "INSERT INTO " + MIGRATION_TABLE + " (filename, checksum) VALUES " + placeholders.join(", ");
}

async function runMigrations(options) {
	options = options || {};
	var connection = options.connection;
	if (!connection || typeof connection.query !== "function") {
		throw new Error("runMigrations requires a database connection.");
	}
	var log = typeof options.log === "function" ? options.log : console.log;
	var warn = typeof options.warn === "function" ? options.warn : console.warn;
	var migrationsDir = options.migrationsDir || resolveMigrationsDir();
	var dryRun = !!options.dryRun;
	var baseline = !!options.baseline;
	var through = options.through || null;

	if (through && !baseline) {
		throw new Error("--through can only be used together with --baseline.");
	}

	var files = loadMigrationFiles(migrationsDir);

	if (baseline) {
		var baselineFiles = selectBaselineFiles(files, through);
		var existingTable = await migrationTableExists(connection);
		var existingApplied = existingTable ? await loadAppliedMigrations(connection) : new Map();
		if (existingApplied.size > 0) {
			throw new Error(
				"Refusing to baseline: " + MIGRATION_TABLE + " already contains " + existingApplied.size +
				" applied migration(s)."
			);
		}
		if (dryRun) {
			for (var b = 0; b < baselineFiles.length; b++) {
				log("[baseline][dry-run] " + baselineFiles[b].filename);
			}
			log("[baseline][dry-run] Would record " + baselineFiles.length + " migration(s) as applied without executing them.");
			return {
				baseline: true,
				dryRun: true,
				files: baselineFiles.map(function (file) { return file.filename; })
			};
		}

		var lockAcquired = false;
		try {
			await acquireLock(connection);
			lockAcquired = true;
			await ensureMigrationTable(connection);
			// Re-check after acquiring the lock in case another process baselined or migrated.
			if ((await loadAppliedMigrations(connection)).size > 0) {
				throw new Error("Refusing to baseline: " + MIGRATION_TABLE + " is no longer empty.");
			}
			if (baselineFiles.length > 0) {
				var values = [];
				for (var v = 0; v < baselineFiles.length; v++) {
					values.push(baselineFiles[v].filename, baselineFiles[v].checksum);
					log("[baseline] " + baselineFiles[v].filename);
				}
				await query(connection, buildInsertSql(baselineFiles.length), values);
			}
			log("[baseline] Recorded " + baselineFiles.length + " migration(s) as applied; no SQL was executed.");
			return {
				baseline: true,
				dryRun: false,
				files: baselineFiles.map(function (file) { return file.filename; })
			};
		} finally {
			if (lockAcquired) await releaseLock(connection);
		}
	}

	if (dryRun) {
		var dryTable = await migrationTableExists(connection);
		var dryApplied = dryTable ? await loadAppliedMigrations(connection) : new Map();
		var dryPending = inspectMigrations(files, dryApplied, warn);
		if (!dryPending.length) {
			log("[migrate][dry-run] No pending migrations.");
		} else {
			for (var d = 0; d < dryPending.length; d++) {
				log("[migrate][dry-run] Would apply " + dryPending[d].filename);
			}
			log("[migrate][dry-run] " + dryPending.length + " pending migration(s); no changes made.");
		}
		return {
			baseline: false,
			dryRun: true,
			applied: [],
			pending: dryPending.map(function (file) { return file.filename; })
		};
	}

	var appliedNames = [];
	var appliedLock = false;
	try {
		await acquireLock(connection);
		appliedLock = true;
		await ensureMigrationTable(connection);
		var applied = await loadAppliedMigrations(connection);
		var pending = inspectMigrations(files, applied, warn);
		if (!pending.length) {
			log("[migrate] No pending migrations.");
			return { baseline: false, dryRun: false, applied: [], pending: [] };
		}
		for (var p = 0; p < pending.length; p++) {
			var migration = pending[p];
			log("[migrate] Applying " + migration.filename);
			try {
				if (migration.sql.trim()) await query(connection, migration.sql);
			} catch (err) {
				var message = err && err.message ? err.message : String(err);
				throw new Error(
					"Migration " + migration.filename + " failed: " + message +
					". Stopped; later migrations were not applied and this migration was not recorded. " +
					"Because MySQL DDL is not transactional, inspect the schema and restore from backup if statements applied partially."
				);
			}
			await query(
				connection,
				"INSERT INTO " + MIGRATION_TABLE + " (filename, checksum) VALUES (?, ?)",
				[migration.filename, migration.checksum]
			);
			appliedNames.push(migration.filename);
			log("[migrate] Applied " + migration.filename);
		}
		return { baseline: false, dryRun: false, applied: appliedNames, pending: [] };
	} finally {
		if (appliedLock) await releaseLock(connection);
	}
}

function parseArgs(argv) {
	var options = {
		dryRun: false,
		baseline: false,
		through: null,
		help: false
	};
	argv = Array.isArray(argv) ? argv : [];
	for (var k = 0; k < argv.length; k++) {
		var arg = String(argv[k]);
		if (arg === "--help" || arg === "-h") {
			options.help = true;
		} else if (arg === "--dry-run") {
			options.dryRun = true;
		} else if (arg === "--baseline") {
			options.baseline = true;
		} else if (arg === "--through") {
			if (k + 1 >= argv.length) throw new Error("--through requires a migration filename.");
			options.through = String(argv[++k]);
		} else if (arg.indexOf("--through=") === 0) {
			options.through = arg.slice("--through=".length);
			if (!options.through) throw new Error("--through requires a migration filename.");
		} else {
			throw new Error("Unknown argument: " + arg);
		}
	}
	if (options.through && !options.baseline) {
		throw new Error("--through can only be used together with --baseline.");
	}
	return options;
}

function printUsage(log) {
	log = log || console.log;
	log("Usage: node -r ./.pnp.cjs ./scripts/runMigrations.js [options]");
	log("");
	log("Options:");
	log("  --dry-run               Show pending migrations without changing the database");
	log("  --baseline              Record existing migrations as applied without executing them");
	log("  --through <filename>    With --baseline, only record migrations through this filename");
	log("  --help                  Show this help");
	log("");
	log("Default mode applies pending data/migrations/*.sql files in filename order.");
	log("For an existing untracked database, verify the schema first and run --baseline once.");
}

async function main(argv) {
	var options = parseArgs(argv);
	if (options.help) {
		printUsage();
		return;
	}
	var config = require("../../../common/config.js");
	var mysql = require("mysql");
	var connection = mysql.createConnection({
		host: config.mysql.host,
		user: config.mysql.user,
		password: config.mysql.password,
		database: config.mysql.database,
		multipleStatements: true
	});
	await new Promise(function (resolve, reject) {
		connection.connect(function (err) {
			if (err) reject(err);
			else resolve();
		});
	});
	try {
		await runMigrations({
			connection: connection,
			migrationsDir: resolveMigrationsDir(),
			dryRun: options.dryRun,
			baseline: options.baseline,
			through: options.through
		});
	} finally {
		await new Promise(function (resolve) {
			try {
				connection.end(function () { resolve(); });
			} catch (e) {
				resolve();
			}
		});
	}
}

module.exports = {
	MIGRATION_TABLE: MIGRATION_TABLE,
	LOCK_NAME: LOCK_NAME,
	CREATE_MIGRATION_TABLE_SQL: CREATE_MIGRATION_TABLE_SQL,
	computeChecksum: computeChecksum,
	normalizeSql: normalizeSql,
	resolveMigrationsDir: resolveMigrationsDir,
	loadMigrationFiles: loadMigrationFiles,
	inspectMigrations: inspectMigrations,
	selectBaselineFiles: selectBaselineFiles,
	runMigrations: runMigrations,
	parseArgs: parseArgs,
	printUsage: printUsage
};

if (require.main === module) {
	main(process.argv.slice(2)).catch(function (err) {
		console.error("[migrate] ERROR:", err && err.message ? err.message : err);
		process.exitCode = 1;
	});
}
