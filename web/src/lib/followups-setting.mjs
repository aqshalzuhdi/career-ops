

export function followupsEnabledFromProfile(profile) {
  return profile?.follow_ups?.enabled !== false;
}
