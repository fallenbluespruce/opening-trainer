import { localDay } from '../lib/schedule.ts'
import { backup, readProgress, restore } from '../lib/store.ts'
import { button, h, mount } from '../ui.ts'

export function backupScreen(onExit: () => void) {
  const status = h('p', { class: 'status', role: 'status' })
  const say = (t: string) => (status.textContent = t)

  async function saveFile() {
    const file = new File([backup()], `opening-trainer-${localDay(Date.now())}.json`, { type: 'application/json' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        say('Backup handed over. Choose “Save to Files” to keep it.')
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    const url = URL.createObjectURL(file)
    h('a', { href: url, download: file.name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    say('Look for the backup in your downloads. If nothing arrived, use Copy as text instead.')
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(backup())
      say('Copied. Paste it somewhere safe, such as a note to yourself.')
    } catch {
      text.value = backup()
      text.select()
      say('Copying was blocked. Your backup is in the box below: select it all and copy it.')
    }
  }

  const text = h('textarea', { id: 'backup-text', rows: 4, 'aria-label': 'Backup text', placeholder: 'Paste backup text here', autocapitalize: 'off', spellcheck: 'false' })
  const file = h('input', { type: 'file', id: 'backup-file', accept: '.json,application/json,text/plain', hidden: true, onchange: async () => {
    const f = file.files?.[0]
    if (f) check(await f.text())
    file.value = ''
  } })
  const confirmBox = h('div', { class: 'stack' })

  /** Show what is in the backup and ask before replacing anything. */
  function check(raw: string) {
    const p = readProgress(raw.trim())
    confirmBox.replaceChildren()
    if (!p) return say('That isn’t a backup from this app. Nothing was changed.')
    say(`This backup has ${Object.keys(p.cards).length} positions and ${p.days.length} days of practice. It will replace the progress on this device.`)
    confirmBox.append(
      button('Replace my progress', () => {
        restore(raw)
        confirmBox.replaceChildren()
        say('Restored.')
      }, 'primary'),
      button('Cancel', () => (confirmBox.replaceChildren(), say('Nothing was changed.'))),
    )
  }

  mount(
    h('main', { class: 'home' },
      h('h1', {}, 'Backup'),
      h('p', { class: 'lead' }, 'Your progress is stored only on this phone. Save a copy now and then.'),
      h('div', { class: 'stack' }, button('Save a backup file', saveFile, 'primary'), button('Copy as text', copy)),
      h('h2', {}, 'Restore'),
      h('div', { class: 'stack' }, button('Choose a backup file', () => file.click()), file, text, button('Restore from text', () => check(text.value))),
      status, confirmBox,
      button('Back', onExit, 'quiet wide')),
  )
}
