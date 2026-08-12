const { SchemaMigrator, SchemaGapError } = require("../dist/index.js");

function main() {
  const migrator = new SchemaMigrator();

  migrator.register({
    from: 1,
    to: 2,
    migrate: (doc) => ({ ...doc, fullName: `${doc.firstName} ${doc.lastName}` }),
    revert: (doc) => {
      const [firstName, ...rest] = doc.fullName.split(" ");
      const { fullName, ...rest2 } = doc;
      return { ...rest2, firstName, lastName: rest.join(" ") };
    },
  });

  migrator.register({
    from: 2,
    to: 3,
    migrate: (doc) => {
      const { firstName, lastName, ...rest } = doc;
      return { ...rest };
    },
    // no revert: 3 -> 2 downgrade is intentionally unsupported (data loss on firstName/lastName)
  });

  console.log(`Registered chain reaches latestVersion = ${migrator.latestVersion}`);

  const v1doc = { schemaVersion: 1, firstName: "Ada", lastName: "Lovelace" };
  console.log("\nv1 doc:", v1doc);

  const v3doc = migrator.migrate(v1doc);
  console.log("migrated to latest (v3):", v3doc);

  // Prove the old bug is fixed: a doc already at v2 must NOT re-run the 1->2 transform.
  const alreadyV2 = { schemaVersion: 2, fullName: "Grace Hopper" };
  const migratedFromV2 = migrator.migrate(alreadyV2);
  console.log("\nv2 doc migrated to v3 (should NOT re-add fullName, it's already gone):", migratedFromV2);

  // Downgrade v2 -> v1 using revert()
  const v2doc = { schemaVersion: 2, fullName: "Alan Turing" };
  const backToV1 = migrator.migrate(v2doc, { toVersion: 1 });
  console.log("\nv2 doc downgraded to v1:", backToV1);

  // Gap detection: a doc claiming a version with no registered path forward
  console.log("\nGap detection test (doc at version 5, no transform registered from 5):");
  try {
    migrator.migrate({ schemaVersion: 5, foo: "bar" });
    console.log("ERROR: expected SchemaGapError, none thrown");
  } catch (err) {
    console.log(`Correctly threw: ${err.name}: ${err.message}`);
  }

  // Batch helper
  console.log("\nBatch migrating 3 docs (one has a version gap):");
  const { migrated, errors } = migrator.migrateBatch([
    { schemaVersion: 1, firstName: "A", lastName: "B" },
    { schemaVersion: 2, fullName: "C D" },
    { schemaVersion: 9, broken: true },
  ]);
  console.log(`  migrated: ${migrated.length}, errors: ${errors.length} (${errors[0]?.error.name})`);
}

main();
