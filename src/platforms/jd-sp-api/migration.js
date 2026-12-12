export const ADDRESS_CONFIG_MIGRATION_VERSION = 1;

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** Build the one-time, scoped reset plan without touching unrelated local settings. */
export function planAddressConfigMigration(store, version = ADDRESS_CONFIG_MIGRATION_VERSION) {
  const current = plainObject(store);
  const settings = plainObject(current.settings);
  const jos = plainObject(settings.jos);
  const currentVersion = Number(jos.addressConfigMigrationVersion) || 0;
  if (currentVersion >= version) return { required: false, next: current };

  return {
    required: true,
    next: {
      ...current,
      settings: {
        ...settings,
        jos: {
          ...jos,
          drafts: {},
          addressConfigMigrationVersion: version
        }
      },
      credentials: null,
      credentialHistory: [],
      history: []
    }
  };
}
