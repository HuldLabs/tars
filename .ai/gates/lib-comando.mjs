// The command without what is provably TEXT: heredoc bodies and the quoted arguments of -m/--message, echo, printf, grep
// and rg. A body stays when something runs it (shell, interpreter, ssh, or a substitution under an unquoted delimiter),
// and double quotes with a substitution stay too. Quotes left over belong to the command and become spaces, so
// `bash -c "git add -A"` is judged. JS twin of `.ai/guards/lib-json.sh`: same rules, same cases (Endurance, 01/11).
const RUNS = /(?:^|[\s;&|/(])(?:(?:ba|z|da|k)?sh|ssh|python[\d.]*|node|nodejs|bun|deno|perl|ruby|php|psql|mysql|source|eval|xargs)(?=[\s;&|)]|$)/

export function stripHeredoc(cmd) {
  const out = []
  let open = null
  for (const line of String(cmd ?? '').split('\n')) {
    if (open) {
      if ((open.dash ? line.replace(/^\t+/, '') : line) === open.end) open = null
      else if (open.keep || (!open.quoted && /\$\(|`/.test(line))) out.push(line)
      continue
    }
    const h = /(?:^|[^<])<<(-?)\s*(["']?)([A-Za-z_]\w*)["']?/.exec(line)
    if (h) open = { end: h[3], dash: Boolean(h[1]), quoted: Boolean(h[2]), keep: RUNS.test(line) }
    out.push(line)
  }
  return out.join('\n')
}

export function soComando(cmd) {
  let s = stripHeredoc(cmd).replace(/((?:^|\s)(?:-m|--message)\s+)("[^"$`]*"|'[^']*')/g, '$1_')
  // Piped into a shell, what was printed becomes a command (Endurance, 01/11: `printf '%s' 'git add -A'`).
  if (!/\|\s*(?:ba|z|da)?sh\b/.test(s)) {
    // The segment ends at a separator OUTSIDE quotes: a quoted `;` does not end it (Endurance, 01/11).
    s = s.replace(/(?:^|[\s;&|])(?:echo|printf|grep|rg)\b(?:"[^"]*"|'[^']*'|[^;&|\n"'])*/g, (seg) => seg.replace(/"[^"$`]*"|'[^']*'/g, '_'))
  }
  return s.replace(/["']/g, ' ')
}

const COMPOSE = /docker(?:\s+compose|-compose)(?:\s+\S+)*\s+(?:up|down|restart|rm|stop|kill)(?=\s|$)/i

/** EVERY compose that changes state in the command is local dev (twin of `dev_compose`). */
export function devCompose(cmd) {
  if (/(?:^|[\s;&|])(?:ssh|docker_host=|docker_context=|compose_file=)|--context|\s-h\s|--host/i.test(cmd)) return false
  const changes = cmd.split(/[;&|\n]/).filter((s) => COMPOSE.test(s))
  return changes.length > 0 && changes.every((s) => {
    const files = [...s.matchAll(/(?:^|\s)(?:-f|--file)[=\s]+(\S+)/g)].map((m) => m[1])
    if (!files.length) return /(?:^|\s)(?:-p|--project-name)[=\s]+[a-z0-9_-]*-dev(?=\s|$)/.test(s)
    return files.every((f) => !f.includes('..') && /(?:^|\/)deploy\/dev\/|\.dev\.ya?ml$/.test(f))
  })
}
