const test = require('node:test')
const assert = require('node:assert/strict')
const { expected, problems } = require('../bin/generate-directory')

test('the skills-only edition stands alone', () => {
  const files = expected()
  assert.deepEqual(problems(files), [])
  for (const rel of files.keys()) assert.match(rel, /^(?:README\.md|LICENSE|\.claude-plugin\/plugin\.json|skills\/[a-z-]+\/(?:SKILL|references\/[a-z-]+)\.md)$/)
  assert.equal(JSON.parse(files.get('.claude-plugin/plugin.json')).version, require('../package.json').version)
  for (const name of ['dashboard', 'switch-clients', 'ingest', 'connect']) {
    assert.ok(!files.has(`skills/${name}/SKILL.md`))
    assert.doesNotMatch([...files.values()].join('\n'), new RegExp(`\`${name}\` skill`))
  }
})

test('the edition refuses a download command and a link that leaves its skill', () => {
  const files = new Map([['skills/a/SKILL.md', 'Run npx thing. See [b](../b/SKILL.md).']])
  assert.equal(problems(files).length, 2)
})
