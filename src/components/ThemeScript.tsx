// One of two sanctioned homes for `dangerouslySetInnerHTML` (see
// eslint.config.mjs). A raw inline <script> that must run *synchronously during
// HTML parsing, before first paint*, to set the theme class — otherwise a
// dark-mode visitor sees a white flash. `next/script` (even
// `beforeInteractive`) runs a tick later and flashed, so this is a plain inline
// script rendered directly into the document instead.
//
// The body is a static, self-authored string with no interpolated data (no
// injection surface). It mirrors `readStoredTheme` in lib/client/theme.ts —
// duplicated because it must execute before any module loads and so can't
// import that file. Anything but a stored "light" or "dark" follows the system,
// blocked storage included; `ThemeScript.test.tsx` runs the two side by side.
const themeInitScript = `(function(){var t=null;try{t=localStorage.getItem('theme')}catch(e){}var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.add(d?'dark':'light')})()`

export default function ThemeScript() {
	return <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
}
