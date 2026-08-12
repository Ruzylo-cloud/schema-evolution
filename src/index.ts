/**
 * schema-evolution — a versioned data migrator. Register `{from, to, migrate}`
 * transforms and walk any document forward (or backward) through the chain
 * to the version you need, based on `doc.schemaVersion`.
 */

export interface SchemaDoc {
  schemaVersion: number;
  [key: string]: unknown;
}

export interface Transform<T extends SchemaDoc = SchemaDoc> {
  from: number;
  to: number;
  /** Transform a document at version `from` into one at version `to`. Must set `schemaVersion` to `to` (or it will be set automatically). */
  migrate(doc: T): T;
  /** Optional inverse, enabling downgrade migration. */
  revert?(doc: T): T;
}

export interface MigrateOptions {
  /** Target version. Defaults to the latest version reachable from the document's current version. */
  toVersion?: number;
}

export class SchemaGapError extends Error {
  constructor(fromVersion: number, attemptedNext: number) {
    super(
      `schema-evolution: no transform registered starting at version ${fromVersion} ` +
        `(needed to reach ${attemptedNext}) — the version chain has a gap`
    );
    this.name = "SchemaGapError";
  }
}

export class SchemaMonotonicityError extends Error {
  constructor(transform: { from: number; to: number }) {
    super(
      `schema-evolution: invalid transform ${transform.from} -> ${transform.to} — ` +
        `"to" must be exactly one greater than "from" for forward transforms in this registry`
    );
    this.name = "SchemaMonotonicityError";
  }
}

/**
 * Registers versioned transforms and migrates documents along the chain.
 * Each transform only ever runs when the document's current version
 * actually matches that transform's `from` — that's the fix for the
 * classic bug where every registered transform runs unconditionally on
 * every document regardless of its starting version.
 */
export class SchemaMigrator<T extends SchemaDoc = SchemaDoc> {
  private forward: Map<number, Transform<T>> = new Map(); // keyed by `from`
  private maxVersion = 0;
  private minVersion = Infinity;

  /**
   * Register a transform. Forward transforms (`to > from`) must step
   * exactly +1 (monotonic, no skipping) — this keeps gap detection
   * well-defined. Throws on non-monotonic or duplicate `from` registration.
   */
  register(transform: Transform<T>): this {
    if (transform.to !== transform.from + 1) {
      throw new SchemaMonotonicityError(transform);
    }
    if (this.forward.has(transform.from)) {
      throw new Error(`schema-evolution: a transform from version ${transform.from} is already registered`);
    }
    this.forward.set(transform.from, transform);
    this.maxVersion = Math.max(this.maxVersion, transform.to);
    this.minVersion = Math.min(this.minVersion, transform.from);
    return this;
  }

  /** Highest version reachable by the registered forward chain. */
  get latestVersion(): number {
    return this.forward.size === 0 ? 0 : this.maxVersion;
  }

  /**
   * Migrate `doc` from its current `schemaVersion` to `toVersion`
   * (default: latest). Walks the chain one step at a time — each step
   * only fires the transform whose `from` matches the document's current
   * version, so documents already at a given version never get
   * re-transformed. Throws `SchemaGapError` if a required step is missing.
   */
  migrate(doc: T, options: MigrateOptions = {}): T {
    const target = options.toVersion ?? this.latestVersion;
    let current: T = { ...doc };
    const currentVersion = () => current.schemaVersion;

    if (currentVersion() === target) return current;

    if (currentVersion() < target) {
      while (currentVersion() < target) {
        const transform = this.forward.get(currentVersion());
        if (!transform) {
          throw new SchemaGapError(currentVersion(), currentVersion() + 1);
        }
        const result = transform.migrate(current);
        current = { ...result, schemaVersion: transform.to };
      }
      return current;
    }

    // Downgrade path
    while (currentVersion() > target) {
      const transform = this.forward.get(currentVersion() - 1);
      if (!transform) {
        throw new SchemaGapError(currentVersion(), currentVersion() - 1);
      }
      if (!transform.revert) {
        throw new Error(
          `schema-evolution: cannot downgrade past version ${currentVersion()} — ` +
            `the transform ${transform.from} -> ${transform.to} has no revert()`
        );
      }
      const result = transform.revert(current);
      current = { ...result, schemaVersion: transform.from };
    }
    return current;
  }

  /** Migrate a batch of documents, each to the same target (default: latest). Errors are collected, not thrown, so one bad doc doesn't stop the batch. */
  migrateBatch(
    docs: T[],
    options: MigrateOptions = {}
  ): { migrated: T[]; errors: { index: number; doc: T; error: Error }[] } {
    const migrated: T[] = [];
    const errors: { index: number; doc: T; error: Error }[] = [];
    docs.forEach((doc, index) => {
      try {
        migrated.push(this.migrate(doc, options));
      } catch (error) {
        errors.push({ index, doc, error: error as Error });
      }
    });
    return { migrated, errors };
  }
}

export default SchemaMigrator;
