
export async function saveBuiltCv({ build, isClosed, onError, onWarnings, save, render }) {
  const built = await build();
  if (isClosed()) return;
  if (!built.ok) {
    onError(built.error);
    return;
  }
  onWarnings(built.warnings);
  if (save(built)) await render(built);
}
