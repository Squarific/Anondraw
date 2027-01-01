"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const migrations = require(path.join(root, "src", "server", "playerServer", "scripts", "runMigrations.js"));

function createTempMigrations(files) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anondraw-migrations-"));
	for (const name of Object.keys(files)) {
		fs.writeFileSync(path.join(dir, name), files[name], "utf8");
	}
	return dir;
}

function createFakeConnection(initial) {
	const state = Object.assign({
		tableExists: false,
		applied: new Map(),
		executed: [],
		queries: [],
		lockResult: 1,
		failOnSql: null
	}, initial || {});
	const connection = {
		query: function (sql, values, callback) {
			if (typeof values === "function") {
				callback = values;
				values = undefined;
			}
			state.queries.push({ sql: sql, values: values });
			const trimmed = String(sql).trim();
			let result;
			try {
				if (/FROM information_schema\.TABLES/i.test(trimmed)) {
					result = [{ count: state.tableExists ? 1 : 0 }];
				} else if (/^CREATE TABLE IF NOT EXISTS schema_migrations/i.test(trimmed)) {
					state.tableExists = true;
					result = { affectedRows: 0 };
				} else if (/^SELECT GET_LOCK/i.test(trimmed)) {
					result = [{ acquired: state.lockResult }];
				} else if (/^SELECT RELEASE_LOCK/i.test(trimmed)) {
					result = [{ released: 1 }];
				} else if (/^SELECT filename, checksum FROM schema_migrations/i.test(trimmed)) {
					result = Array.from(state.applied.entries()).map(function (entry) {
						return { filename: entry[0], checksum: entry[1] };
					});
				} else if (/^INSERT INTO schema_migrations/i.test(trimmed)) {
					if (!Array.isArray(values) || values.length % 2 !== 0) {
						throw new Error("Unexpected migration insert values");
					}
					for (let k = 0; k < values.length; k += 2) {
						state.applied.set(values[k], values[k + 1]);
					}
					result = { affectedRows: values.length / 2 };
				} else if (state.failOnSql && trimmed.indexOf(state.failOnSql) !== -1) {
					throw new Error("simulated SQL failure");
				} else {
					state.executed.push(trimmed);
					result = { executed: true };
				}
			} catch (err) {
				if (callback) callback(err);
				return;
			}
			if (callback) callback(null, result);
		}
	};
	return { connection: connection, state: state };
}

function captureLogs() {
	const lines = [];
	return {
		lines: lines,
		log: function (line) { lines.push(String(line)); },
		warn: function (line) { lines.push("WARN " + line); }
	};
}

test("parseArgs validates migration runner flags", function () {
	assert.deepEqual(JSON.parse(JSON.stringify(migrations.parseArgs([]))), {
		dryRun: false,
		baseline: false,
		through: null,
		help: false
	});
	assert.deepEqual(JSON.parse(JSON.stringify(migrations.parseArgs([
		"--dry-run", "--baseline", "--through", "20270101_feedback_posts.sql"
	]))), {
		dryRun: true,
		baseline: true,
		through: "20270101_feedback_posts.sql",
		help: false
	});
	assert.equal(migrations.parseArgs(["--through=20270101_feedback_posts.sql", "--baseline"]).through, "20270101_feedback_posts.sql");
	assert.equal(migrations.parseArgs(["--help"]).help, true);
	assert.throws(function () { migrations.parseArgs(["--unknown"]); }, /Unknown argument/);
	assert.throws(function () { migrations.parseArgs(["--through"]); }, /requires a migration filename/);
	assert.throws(function () { migrations.parseArgs(["--through", "x.sql"]); }, /only be used together with --baseline/);
});

test("loadMigrationFiles sorts SQL files and normalizes line endings for checksums", function () {
	const dir = createTempMigrations({
		"20270102_b.sql": "SELECT 2;\r\n",
		"20270101_a.sql": "SELECT 1;\n",
		"README.txt": "ignored"
	});
	try {
		const files = migrations.loadMigrationFiles(dir);
		assert.deepEqual(files.map(function (file) { return file.filename; }), [
			"20270101_a.sql",
			"20270102_b.sql"
		]);
		assert.equal(
			migrations.computeChecksum("SELECT 1;\n"),
			migrations.computeChecksum("SELECT 1;\r\n")
		);
		assert.equal(files[1].checksum, migrations.computeChecksum("SELECT 2;\n"));
		const realFiles = migrations.loadMigrationFiles(path.join(root, "data", "migrations"));
		assert.ok(realFiles.length >= 22);
		assert.equal(realFiles.some(function (file) { return file.filename === "20270101_capacity_bypass.sql"; }), true);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("runMigrations applies pending files in order under an advisory lock", async function () {
	const dir = createTempMigrations({
		"20270101_a.sql": "CREATE TABLE a (id INT);\n",
		"20270102_b.sql": "CREATE TABLE b (id INT);\n"
	});
	try {
		const fake = createFakeConnection();
		const logs = captureLogs();
		const result = await migrations.runMigrations({
			connection: fake.connection,
			migrationsDir: dir,
			log: logs.log,
			warn: logs.warn
		});
		assert.deepEqual(result, {
			baseline: false,
			dryRun: false,
			applied: ["20270101_a.sql", "20270102_b.sql"],
			pending: []
		});
		assert.deepEqual(fake.state.executed, [
			"CREATE TABLE a (id INT);",
			"CREATE TABLE b (id INT);"
		]);
		const files = migrations.loadMigrationFiles(dir);
		assert.equal(fake.state.applied.get(files[0].filename), files[0].checksum);
		assert.equal(fake.state.applied.get(files[1].filename), files[1].checksum);
		const queries = fake.state.queries.map(function (entry) { return entry.sql.trim(); });
		assert.match(queries[0], /^SELECT GET_LOCK/);
		assert.match(queries[1], /^CREATE TABLE IF NOT EXISTS schema_migrations/);
		assert.match(queries[queries.length - 1], /^SELECT RELEASE_LOCK/);
		assert.equal(logs.lines.some(function (line) { return /Applying 20270101_a\.sql/.test(line); }), true);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("runMigrations skips applied files and refuses checksum drift before executing pending SQL", async function () {
	const dir = createTempMigrations({
		"20270101_a.sql": "SELECT 1;\n",
		"20270102_b.sql": "SELECT 2;\n"
	});
	try {
		const files = migrations.loadMigrationFiles(dir);
		const fake = createFakeConnection({ tableExists: true });
		fake.state.applied.set(files[0].filename, files[0].checksum);
		const result = await migrations.runMigrations({
			connection: fake.connection,
			migrationsDir: dir,
			log: function () {},
			warn: function () {}
		});
		assert.deepEqual(result.applied, ["20270102_b.sql"]);
		assert.deepEqual(fake.state.executed, ["SELECT 2;"]);

		const drifted = createFakeConnection({ tableExists: true });
		drifted.state.applied.set(files[0].filename, "0".repeat(64));
		await assert.rejects(
			migrations.runMigrations({
				connection: drifted.connection,
				migrationsDir: dir,
				log: function () {},
				warn: function () {}
			}),
			/Checksum mismatch for already-applied migration 20270101_a\.sql/
		);
		assert.deepEqual(drifted.state.executed, [], "must not apply later migrations after checksum drift");
		assert.equal(drifted.state.queries.some(function (entry) { return /^SELECT RELEASE_LOCK/.test(entry.sql.trim()); }), true);

		const missing = createFakeConnection({ tableExists: true });
		missing.state.applied.set("20200101_removed.sql", "a".repeat(64));
		const logs = captureLogs();
		const missingResult = await migrations.runMigrations({
			connection: missing.connection,
			migrationsDir: dir,
			log: logs.log,
			warn: logs.warn
		});
		assert.deepEqual(missingResult.applied, ["20270101_a.sql", "20270102_b.sql"]);
		assert.equal(logs.lines.some(function (line) { return /not present locally: 20200101_removed\.sql/.test(line); }), true);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("runMigrations stops on SQL failure, does not record the failed file, and releases the lock", async function () {
	const dir = createTempMigrations({
		"20270101_a.sql": "SELECT 1;\n",
		"20270102_b.sql": "BROKEN STATEMENT;\n",
		"20270103_c.sql": "SELECT 3;\n"
	});
	try {
		const files = migrations.loadMigrationFiles(dir);
		const fake = createFakeConnection({ failOnSql: "BROKEN STATEMENT" });
		await assert.rejects(
			migrations.runMigrations({
				connection: fake.connection,
				migrationsDir: dir,
				log: function () {},
				warn: function () {}
			}),
			/Migration 20270102_b\.sql failed: simulated SQL failure/
		);
		assert.deepEqual(fake.state.executed, ["SELECT 1;"]);
		assert.equal(fake.state.applied.has(files[0].filename), true);
		assert.equal(fake.state.applied.has(files[1].filename), false);
		assert.equal(fake.state.applied.has(files[2].filename), false);
		assert.equal(fake.state.queries.some(function (entry) { return /^SELECT RELEASE_LOCK/.test(entry.sql.trim()); }), true);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("runMigrations dry run reports pending files without any writes", async function () {
	const dir = createTempMigrations({
		"20270101_a.sql": "SELECT 1;\n",
		"20270102_b.sql": "SELECT 2;\n"
	});
	try {
		const fake = createFakeConnection();
		const logs = captureLogs();
		const result = await migrations.runMigrations({
			connection: fake.connection,
			migrationsDir: dir,
			dryRun: true,
			log: logs.log,
			warn: logs.warn
		});
		assert.deepEqual(result.pending, ["20270101_a.sql", "20270102_b.sql"]);
		assert.deepEqual(result.applied, []);
		assert.equal(fake.state.tableExists, false);
		assert.deepEqual(fake.state.executed, []);
		assert.equal(fake.state.queries.some(function (entry) {
			return /^(CREATE|INSERT|SELECT GET_LOCK|SELECT RELEASE_LOCK)/i.test(entry.sql.trim());
		}), false);
		assert.equal(logs.lines.some(function (line) { return /Would apply 20270101_a\.sql/.test(line); }), true);

		const appliedFake = createFakeConnection({ tableExists: true });
		appliedFake.state.applied.set("20270101_a.sql", migrations.computeChecksum("SELECT 1;\n"));
		const secondLogs = captureLogs();
		const second = await migrations.runMigrations({
			connection: appliedFake.connection,
			migrationsDir: dir,
			dryRun: true,
			log: secondLogs.log,
			warn: secondLogs.warn
		});
		assert.deepEqual(second.pending, ["20270102_b.sql"]);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("baseline records migrations without executing them and refuses non-empty tracking tables", async function () {
	const dir = createTempMigrations({
		"20270101_a.sql": "CREATE TABLE a (id INT);\n",
		"20270102_b.sql": "CREATE TABLE b (id INT);\n"
	});
	try {
		const files = migrations.loadMigrationFiles(dir);
		const fake = createFakeConnection();
		const logs = captureLogs();
		const baseline = await migrations.runMigrations({
			connection: fake.connection,
			migrationsDir: dir,
			baseline: true,
			log: logs.log,
			warn: logs.warn
		});
		assert.deepEqual(baseline.files, ["20270101_a.sql", "20270102_b.sql"]);
		assert.deepEqual(fake.state.executed, []);
		assert.equal(fake.state.applied.get(files[0].filename), files[0].checksum);
		assert.equal(fake.state.applied.get(files[1].filename), files[1].checksum);
		assert.equal(logs.lines.some(function (line) { return /no SQL was executed/.test(line); }), true);

		const refused = createFakeConnection({ tableExists: true });
		refused.state.applied.set(files[0].filename, files[0].checksum);
		await assert.rejects(
			migrations.runMigrations({
				connection: refused.connection,
				migrationsDir: dir,
				baseline: true,
				log: function () {},
				warn: function () {}
			}),
			/Refusing to baseline/
		);
		assert.equal(refused.state.executed.length, 0);

		const partial = createFakeConnection();
		const partialResult = await migrations.runMigrations({
			connection: partial.connection,
			migrationsDir: dir,
			baseline: true,
			through: "20270101_a.sql",
			log: function () {},
			warn: function () {}
		});
		assert.deepEqual(partialResult.files, ["20270101_a.sql"]);
		assert.equal(partial.state.applied.size, 1);
		const appliedAfterBaseline = await migrations.runMigrations({
			connection: partial.connection,
			migrationsDir: dir,
			log: function () {},
			warn: function () {}
		});
		assert.deepEqual(appliedAfterBaseline.applied, ["20270102_b.sql"]);
		assert.deepEqual(partial.state.executed, ["CREATE TABLE b (id INT);"]);

		const dryFake = createFakeConnection();
		const dryLogs = captureLogs();
		const dryResult = await migrations.runMigrations({
			connection: dryFake.connection,
			migrationsDir: dir,
			baseline: true,
			dryRun: true,
			log: dryLogs.log,
			warn: dryLogs.warn
		});
		assert.deepEqual(dryResult.files, ["20270101_a.sql", "20270102_b.sql"]);
		assert.equal(dryFake.state.tableExists, false);
		assert.equal(dryFake.state.queries.length, 1, "dry-run baseline only inspects the tracking table");
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("fresh database seed records every current migration with matching normalized checksum", function () {
	const seedPath = path.join(root, "data", "start", "schema_migrations.sql");
	const seedSql = fs.readFileSync(seedPath, "utf8");
	assert.match(seedSql, /CREATE TABLE IF NOT EXISTS schema_migrations/);
	assert.match(seedSql, /filename VARCHAR\(255\) NOT NULL/);
	assert.match(seedSql, /checksum CHAR\(64\) NOT NULL/);
	assert.match(seedSql, /applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP/);

	const seeded = new Map();
	const entryPattern = /\('([^']+\.sql)', '([0-9a-f]{64})'\)/g;
	let match;
	while ((match = entryPattern.exec(seedSql)) !== null) {
		assert.equal(seeded.has(match[1]), false, "duplicate seeded migration: " + match[1]);
		seeded.set(match[1], match[2]);
	}
	const files = migrations.loadMigrationFiles(path.join(root, "data", "migrations"));
	assert.equal(seeded.size, files.length, "schema_migrations.sql must list every data/migrations file");
	for (const file of files) {
		assert.equal(seeded.get(file.filename), file.checksum, "seed checksum mismatch for " + file.filename);
	}
	const dockerfile = fs.readFileSync(path.join(root, "src", "server", "playerServer", "Dockerfile"), "utf8");
	assert.ok(dockerfile.includes("COPY ./data/migrations/ ./data/migrations/"));
	const packageJson = JSON.parse(fs.readFileSync(path.join(root, "src", "server", "playerServer", "package.json"), "utf8"));
	assert.equal(packageJson.scripts.migrate, "node ./scripts/runMigrations.js");

	const databaseDocs = fs.readFileSync(path.join(root, "docs", "database.md"), "utf8");
	assert.match(databaseDocs, /Migration runner and applying migrations/);
	assert.match(databaseDocs, /--baseline/);
	assert.match(databaseDocs, /data\/start\/schema_migrations\.sql/);
	assert.doesNotMatch(databaseDocs, /No automatic migration runner/);
	const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
	assert.match(readme, /runMigrations\.js/);
	const docsReadme = fs.readFileSync(path.join(root, "docs", "README.md"), "utf8");
	assert.match(docsReadme, /runMigrations\.js/);
	const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");
	assert.match(agents, /runMigrations\.js/);
	assert.doesNotMatch(agents, /There is no automatic migration runner/);
});
