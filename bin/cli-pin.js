// Text that agents follow may offer to download the CLI. Such a command must name the
// exact released version: an unpinned one runs whatever was published last.
// Guides for people, such as README.md and docs/, are not checked here.
const fs = require('node:fs')
const path = require('node:path')

const agentText = ['skills', '.claude/commands', 'hooks', 'adapters', 'CLAUDE.md.template']

function filesUnder(target) {
  if (!fs.existsSync(target)) return []
  if (!fs.statSync(target).isDirectory()) return [target]
  return fs.readdirSync(target).flatMap(name => filesUnder(path.join(target, name)))
}

function unpinnedDownloads(root, version) {
  const problems = []
  for (const file of agentText.flatMap(rel => filesUnder(path.join(root, rel)))) {
    if (path.basename(file) === 'README.md') continue
    for (const [command, pin] of fs.readFileSync(file, 'utf8').matchAll(/\b(?:npx|npm\s+(?:exec|install|i)|pnpm\s+(?:dlx|add)|yarn\s+(?:dlx|add)|bunx)\s+(?:-(?!-package=fdeops)\S+\s+)*(?:--package=)?fdeops\b(@[^\s`"')]+)?/g)) {
      if (pin !== `@${version}`) problems.push(`${path.relative(root, file)} runs \`${command}\`; pin it to fdeops@${version}`)
    }
  }
  return problems
}

module.exports = { unpinnedDownloads }
