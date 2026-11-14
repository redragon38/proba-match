/** Non-public VPS environments must never compete with the production site. */
export function isPreviewDeployment() {
  return ['preview', 'staging'].includes(process.env.APP_ENV ?? '');
}
