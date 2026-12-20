import {createContext} from 'react'
export type Preferences = {
  sidebar: string
  guides: string
  contrast: string
  measure: string
  readingSize: string
  labelSize: string
  size: string
  labels: string
  particles: string
  font: string
  spacing: string
  spell: string
  week: string
  clock: string
  duration: string
  view: string
  startup: string
  motion: string
  theme: string
  accent: string
  density: string
  fontSize: string
}

export const defaults: Preferences = {
  sidebar: 'Auto',
  guides: 'Subtle',
  contrast: 'Standard',
  measure: 'Standard',
  readingSize: '15 px',
  labelSize: '12 px',
  size: 'Standard',
  labels: 'Auto',
  particles: 'On',
  font: 'Inherit',
  spacing: '1.75',
  spell: 'On',
  week: 'Sunday',
  clock: '12 hour',
  duration: '60 min',
  view: 'Week',
  startup: 'Graph',
  motion: 'System',
  theme: 'Midnight',
  accent: 'Cyan',
  density: 'Comfortable',
  fontSize: 'Default',
}

export const themes: Record<string, { bg: string; panel: string; text: string; muted: string }> = {
  Midnight: { bg: '#202022', panel: '#272729', text: '#e6e4df', muted: '#b0afad' },
  Slate: { bg: '#10151d', panel: '#171f2b', text: '#e5ebf5', muted: '#929daf' },
  'Deep Navy': { bg: '#07101e', panel: '#0b1728', text: '#e4edfa', muted: '#8193ad' },
  Pine: { bg: '#17211f', panel: '#212e2a', text: '#e1eee5', muted: '#abbbb2' },
  Dusk: { bg: '#211f2b', panel: '#2e2b3a', text: '#eee9fa', muted: '#c1b9d1' },
  Espresso: { bg: '#241e1b', panel: '#322a25', text: '#f6eade', muted: '#cbb8a7' },
  Paper: { bg: '#f6f2e8', panel: '#ede8db', text: '#38322b', muted: '#655e53' },
  Light: { bg: '#edf1f6', panel: '#ffffff', text: '#202b3a', muted: '#68778a' },
}

export const accents: Record<string, string> = {
  Cyan: '#80e2f5',
  Purple: '#a78bfa',
  Blue: '#60a5fa',
  Green: '#6ee7b7',
  Orange: '#fb923c',
  Pink: '#f472b6',
  Gold: '#edc56e',
  Coral: '#fa9384',
}

export function normalizePreferences(value: unknown): Preferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...defaults }
  }

  const saved = value as Record<string, unknown>

  return {
    sidebar: typeof saved.sidebar === 'string' && ['Auto', 'Narrow', 'Wide'].includes(saved.sidebar) ? saved.sidebar : defaults.sidebar,
    guides: typeof saved.guides === 'string' && ['Subtle', 'Strong', 'Off'].includes(saved.guides) ? saved.guides : defaults.guides,
    contrast: typeof saved.contrast === 'string' && ['Standard', 'Higher'].includes(saved.contrast) ? saved.contrast : defaults.contrast,
    measure: typeof saved.measure === 'string' && ['Standard', 'Focused', 'Wide'].includes(saved.measure) ? saved.measure : defaults.measure,
    readingSize: typeof saved.readingSize === 'string' && ['15 px', '17 px', '19 px'].includes(saved.readingSize) ? saved.readingSize : defaults.readingSize,
    labelSize: typeof saved.labelSize === 'string' && ['12 px', '14 px', '16 px'].includes(saved.labelSize) ? saved.labelSize : defaults.labelSize,
    size: typeof saved.size === "string" && ["Standard", "Small", "Large"].includes(saved.size) ? saved.size : defaults.size,
    labels: typeof saved.labels === "string" && ["Auto", "Always", "Selected"].includes(saved.labels) ? saved.labels : defaults.labels,
    particles: typeof saved.particles === "string" && ["On", "Off"].includes(saved.particles) ? saved.particles : defaults.particles,
    font: typeof saved.font === "string" && ["Inherit", "Georgia", "Arial", "Monospace"].includes(saved.font) ? saved.font : defaults.font,
    spacing: typeof saved.spacing === "string" && ["1.75", "1.5", "2"].includes(saved.spacing) ? saved.spacing : defaults.spacing,
    spell: typeof saved.spell === "string" && ["On", "Off"].includes(saved.spell) ? saved.spell : defaults.spell,
    week: typeof saved.week === "string" && ["Sunday", "Monday"].includes(saved.week) ? saved.week : defaults.week,
    clock: typeof saved.clock === "string" && ["12 hour", "24 hour"].includes(saved.clock) ? saved.clock : defaults.clock,
    duration: typeof saved.duration === "string" && ["60 min", "15 min", "30 min", "90 min"].includes(saved.duration) ? saved.duration : defaults.duration,
    view: typeof saved.view === "string" && ["Week", "Day", "Month"].includes(saved.view) ? saved.view : defaults.view,
    startup: typeof saved.startup === "string" && ["Graph", "All Notes", "Calendar"].includes(saved.startup) ? saved.startup : defaults.startup,
    motion: typeof saved.motion === "string" && ["System", "Reduced"].includes(saved.motion) ? saved.motion : defaults.motion,
    theme: typeof saved.theme === 'string' && (saved.theme === 'System' || Object.hasOwn(themes, saved.theme))
      ? saved.theme : defaults.theme,
    accent: typeof saved.accent === 'string' && Object.hasOwn(accents, saved.accent)
      ? saved.accent : defaults.accent,
    density: ['Compact', 'Comfortable', 'Spacious'].includes(String(saved.density))
      ? String(saved.density) : defaults.density,
    fontSize: ['Small', 'Default', 'Large'].includes(String(saved.fontSize))
      ? String(saved.fontSize) : defaults.fontSize,
  }
}

export const PreferenceContext = createContext(defaults)
export const controls: Record<string,Record<string,string[]>> = {
  Appearance: {
    density: ['Interface density', 'Compact', 'Comfortable', 'Spacious'],
    fontSize: ['Interface text', 'Small', 'Default', 'Large'],
    contrast: ['Contrast', 'Standard', 'Higher'],
    sidebar: ['Sidebar width', 'Auto', 'Narrow', 'Wide'],
    guides: ['Folder guides', 'Subtle', 'Strong', 'Off'],
  },
  "Graph": {
    labelSize: ['Label size', '12 px', '14 px', '16 px'],
    "size": [
      "Node size",
      "Standard",
      "Small",
      "Large"
    ],
    "labels": [
      "Note labels",
      "Auto",
      "Always",
      "Selected"
    ],
    "particles": [
      "Moving link dots",
      "On",
      "Off"
    ]
  },
  "Editor": {
    measure: ['Writing width', 'Standard', 'Focused', 'Wide'],
    readingSize: ['Reading size', '15 px', '17 px', '19 px'],
    "font": [
      "Reading font",
      "Inherit",
      "Georgia",
      "Arial",
      "Monospace"
    ],
    "spacing": [
      "Line spacing",
      "1.75",
      "1.5",
      "2"
    ],
    "spell": [
      "Browser spellcheck",
      "On",
      "Off"
    ]
  },
  "Calendar": {
    "week": [
      "Week starts on",
      "Sunday",
      "Monday"
    ],
    "clock": [
      "Hour labels",
      "12 hour",
      "24 hour"
    ],
    "duration": [
      "New event length",
      "60 min",
      "15 min",
      "30 min",
      "90 min"
    ],
    "view": [
      "Opening view",
      "Week",
      "Day",
      "Month"
    ]
  },
  "General": {
    "startup": [
      "Open workspace in",
      "Graph",
      "All Notes",
      "Calendar"
    ],
    "motion": [
      "Interface motion",
      "System",
      "Reduced"
    ]
  }
}

export function applyPreferences(preferences: Preferences) {
  const name = preferences.theme === 'System'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'Midnight' : 'Light')
    : preferences.theme
  const theme = themes[name] ?? themes.Midnight
  const light = name === 'Paper' || name === 'Light'
  const raw = accents[preferences.accent] ?? accents.Cyan
  const accent = light ? '#' + [1,3,5].map(i =>
    Math.round(parseInt(raw.slice(i,i+2),16)*.46).toString(16).padStart(2,'0')
  ).join('') : raw
  const root = document.documentElement

  root.style.setProperty('--app-bg', theme.bg)
  root.style.setProperty('--app-panel', theme.panel)
  root.style.setProperty('--app-text', theme.text)
  root.style.setProperty('--app-muted', theme.muted)
  root.style.setProperty('--app-accent', accent)
  root.style.setProperty('--app-accent-soft', `${accent}22`)

  root.style.setProperty('--bg', theme.bg)
  root.style.setProperty('--panel', theme.panel)
  root.style.setProperty('--panel-soft',
    `color-mix(in srgb, ${theme.panel} 72%, ${theme.bg})`)
  root.style.setProperty('--text', theme.text)
  root.style.setProperty('--muted', theme.muted)
  root.style.setProperty('--border',
    `color-mix(in srgb, ${theme.text} 13%, transparent)`)
  root.style.setProperty('--purple', accent)
  root.style.setProperty('--teal', accent)
  root.style.setProperty('--app-font-scale',
    preferences.fontSize === 'Small' ? '0.9' :
    preferences.fontSize === 'Large' ? '1.12' : '1')
  root.dataset.motion = preferences.motion
  root.style.setProperty('--reading-font', preferences.font === 'Inherit' ? 'inherit' : preferences.font)
  root.style.setProperty('--reading-spacing', preferences.spacing)
  root.dataset.density = preferences.density.toLowerCase()
  root.dataset.theme = light ? 'light' : name.toLowerCase()
  root.style.colorScheme = light ? 'light' : 'dark'
  root.dataset.sidebar = preferences.sidebar
  root.dataset.guides = preferences.guides
  root.dataset.contrast = preferences.contrast
  root.dataset.measure = preferences.measure
  root.style.setProperty('--reading-size', parseInt(preferences.readingSize,10)+'px')
}
