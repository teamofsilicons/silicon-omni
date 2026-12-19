export const repository = "https://github.com/teamofsilicons/silicon-omni"
export const installer = "curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash"

// Build the SDK from its public source. Keep the tarball with the consuming
// project so users can reproduce the install without a global npm link.
export const sdkCheckout = `git clone --depth 1 --filter=blob:none --sparse ${repository}.git ../silicon-omni
git -C ../silicon-omni sparse-checkout set sdk/ts`
export const sdkInstall = `npm --prefix ../silicon-omni/sdk/ts ci
npm --prefix ../silicon-omni/sdk/ts run build
npm install "./$(npm pack ../silicon-omni/sdk/ts --silent)"`
