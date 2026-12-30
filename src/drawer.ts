// uxFixes stylesheet: the server-hosted drawer's look (sheet, header, home entries, help,
// article, form, ticket cards) reproduced from measured tokens. Class names mirror the drawer's.
import { drawer as D, focusRing, touchTarget, type themeTokens } from "./tokens.js";

const line = (t: number) => `${t}px`;

export const ICONS: Record<string, string> = {
  back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  send: '<path d="M21 3 10.5 13.5"/><path d="M21 3 14.5 21l-4-7.5L3 9.5Z"/>',
  ticket: '<path d="M3 9a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  help: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="m4.9 4.9 4.2 4.2M14.9 14.9l4.2 4.2M19.1 4.9l-4.2 4.2M9.1 14.9l-4.2 4.2"/>',
};

export function icon(name: string, size = 17): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

export function drawerCss(T: ReturnType<typeof themeTokens>, side: "left" | "right"): string {
  const c = T.colors, e = D.sheet.easing, f = D.fontFamily, hit = line(touchTarget);
  const badges = Object.entries(D.badge).map(([k, [bg, fg]]) => `.b-${k}{background:${bg};color:${fg}}`).join("") +
    `.b-needs_info{background:${c.accentTint};color:${c.accent}}.b-completed{background:${c.accent};color:${c.buttonInk}}`; // states that wait on the user
  return [
    `*{box-sizing:border-box}button,input,textarea{font-family:inherit}[hidden]{display:none!important}`,
    `.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}`,
    `.launcher{position:fixed;bottom:${line(D.launcher.edge)};${side}:${line(D.launcher.edge)};z-index:2147483000;display:inline-flex;align-items:center;gap:${line(D.launcher.gap)};` +
      `min-height:${hit};min-width:${hit};padding:${line(D.launcher.padY)} ${line(D.launcher.padX)};border:1px solid ${c.accentDark};border-radius:${line(D.launcher.radius)};` +
      `background:${c.accent};color:${c.buttonInk};font:${D.launcher.weight} ${D.launcher.size}px/1.2 ${f};box-shadow:${D.launcherShadow};cursor:pointer}`,
    `.launcher:hover{background:${c.accentDark}}.launcher svg{display:block}`,
    `.overlay{position:fixed;inset:0;z-index:${D.sheet.z};display:flex;align-items:stretch;justify-content:flex-end;background:${D.backdrop};animation:fade ${D.sheet.backdropMs}ms ${e} both}`,
    `.sheet{position:relative;width:min(${line(D.sheet.width)},100%);height:100%;background:${c.paper};color:${c.ink};border-radius:${line(D.sheet.radius)} 0 0 ${line(D.sheet.radius)};` +
      `display:flex;flex-direction:column;font-family:${f};transition:width .22s ease;animation:slide ${D.sheet.enterMs}ms ${e} both}`,
    `.sheet.reading{width:min(${line(D.sheet.reading)},100%)}@media(max-width:${D.sheet.mobileMax}px){.sheet,.sheet.reading{width:100%}}`,
    `@keyframes fade{from{opacity:0}to{opacity:1}}@keyframes slide{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}`,
    `@media(prefers-reduced-motion:reduce){.overlay,.sheet{animation:none;transition:none}}`,
    `.head{display:flex;align-items:center;justify-content:space-between;padding:${line(D.head.padY)} ${line(D.head.padX)};border-bottom:1px solid ${c.line};background:${c.paper}}`,
    `.brand{display:flex;align-items:center;gap:${line(D.head.gap)};min-width:0}`,
    `.head h2{margin:0;font-family:${f};font-weight:${D.head.titleWeight};font-size:${D.head.titleSize}px;letter-spacing:${D.head.titleSpacing};color:${c.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
    `.x,.back-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer;color:${c.inkSecondary}}`,
    `.x{width:${line(D.head.close)};height:${line(D.head.close)};border:1px solid ${c.line};border-radius:${line(D.launcher.radius)};background:${c.card}}`,
    `.back-btn{width:${line(D.head.back)};height:${line(D.head.back)};margin-left:-8px;border:0;border-radius:50%;background:transparent}`,
    `.x::after,.back-btn::after{content:'';position:absolute;top:50%;left:50%;width:${hit};height:${hit};transform:translate(-50%,-50%)}`,
    `.x:hover,.back-btn:hover{background:${c.paperHover};color:${c.ink}}svg{display:block}`,
    `.body{display:flex;flex-direction:column;flex:1;overflow:auto;padding:${line(D.body.pad)};background:${c.paper}}`,
    `.form-center{display:contents}.form-center-inner{width:100%}.centered>.form-center-inner{margin-top:auto}.centered>#rkm-ticket-alert{margin-bottom:auto}`,
    `label{display:block;margin:${D.label.marginTop}px 0 ${D.label.marginBottom}px;font:${D.label.weight} ${D.label.size}px/1.5 ${f};color:${c.inkSecondary}}`,
    `input,textarea{display:block;width:100%;min-height:${hit};padding:${D.field.padY}px ${D.field.padX}px;border:1px solid ${c.inputBorder};border-radius:${line(D.field.radius)};` +
      `background:${c.card};color:${c.ink};font:400 ${D.field.size}px/1.5 ${f}}textarea{min-height:${D.field.minTextarea}px;resize:vertical}`,
    `input[type=file]{padding:0;font-size:${T.typography.size.sm}px;color:${c.inkSecondary};cursor:pointer}`,
    `input[type=file]::file-selector-button{min-height:calc(${hit} - 2px);margin:0 ${D.field.padX}px 0 0;padding:0 ${D.secondary.padX}px;border:0;border-right:1px solid ${c.inputBorder};background:${c.paperHover};color:${c.ink};font:${D.secondary.weight} ${T.typography.size.sm}px ${f};cursor:pointer}`,
        `button:focus-visible,input:focus-visible,textarea:focus-visible,a:focus-visible{outline:${focusRing.width}px solid ${c.accent};outline-offset:${focusRing.offset}px}` +
      `input:focus-visible,textarea:focus-visible{border-color:transparent}h2:focus{outline:none}`,
    // after the focus rule so an invalid field keeps its error border and ring while focused
    `input[aria-invalid=true],textarea[aria-invalid=true],input[aria-invalid=true]:focus-visible,textarea[aria-invalid=true]:focus-visible{border-color:${c.errorInk};outline-color:${c.errorInk}}`,
    `.primary,.secondary,.link{width:100%;cursor:pointer;line-height:1.2}`,
    // visual size = drawer; the 44 px touch target is a centred ::after hit area (same trick as the drawer's DS pass)
    `.primary,.secondary,.link,.back,.who-out,.h-cta button{position:relative}`,
    `.primary::after,.secondary::after,.link::after,.back::after,.who-out::after{content:'';position:absolute;top:50%;left:50%;width:max(100%,${hit});height:max(100%,${hit});transform:translate(-50%,-50%)}`,
    `.primary{margin-top:${D.primary.marginTop}px;padding:${D.primary.padY}px ${D.primary.padX}px;border:0;border-radius:${line(D.primary.radius)};background:${c.accent};color:${c.buttonInk};font:${D.primary.weight} ${D.primary.size}px/1.2 ${f}}`,
    `.home-cta{margin:${D.primary.ctaMargin}}.body>div>.primary{margin-top:${D.primary.bodyMarginTop}px}.body>div>.link{margin-top:${D.link.bodyMarginTop}px}`,
    `.primary:hover:not(:disabled){background:${c.accentDark}}.primary:disabled,.secondary:disabled{opacity:.6;cursor:default}`,
    `.secondary{margin-top:${D.secondary.marginTop}px;padding:${D.secondary.padY}px ${D.secondary.padX}px;border:1px solid ${c.line};border-radius:${line(D.primary.radius)};background:${c.card};color:${c.ink};font:${D.secondary.weight} ${D.secondary.size}px/1.1 ${f}}`,
    `.secondary:hover:not(:disabled){background:${c.paperHover}}`,
    `.link{margin-top:${D.link.marginTop}px;border:0;background:none;color:${c.accent};font:${D.link.weight} ${D.link.size}px/1.2 ${f}}`,
    `.msg{margin:${D.msg.marginTop}px 0 0;font:${D.msg.size}px/${D.msg.lineHeight} ${f};color:${c.errorInk};white-space:pre-wrap}.msg.ok{color:${c.okInk}}.msg:empty{margin:0}`,
    `.hint{margin:6px 0 0;font-size:${T.typography.size.xs}px;line-height:1.45;color:${c.muted}}`,
    `.muted{font-size:${T.typography.size.sm}px;line-height:1.5;color:${c.muted}}`,
    `.who{margin:0 0 14px;font-size:${T.typography.size.xs}px;color:${c.muted}}.who strong{font-weight:500;color:${c.ink}}`,
    // home
    `.home{padding:${D.home.padTop}px ${D.home.padX}px ${D.home.padBottom}px}`,
    `.home-hi{margin:0 0 6px;font-family:${f};font-weight:${D.home.hiWeight};font-size:${D.home.hiSize}px;letter-spacing:${D.head.titleSpacing};color:${c.ink}}`,
    `.home-sub{margin:0 0 14px;font-size:${D.home.subSize}px;line-height:1.5;color:${c.inkSecondary}}`,
    `.search{position:relative}.search input{padding:${D.home.searchPadY}px ${D.home.searchPadR}px ${D.home.searchPadY}px ${D.home.searchPadL}px;border-radius:${line(D.field.radius)}}`,
    `.search svg{position:absolute;right:12px;top:50%;transform:translateY(-50%);color:${c.muted};pointer-events:none}`,
    `.home-entries,.h-list{display:flex;flex-direction:column;gap:${D.home.entryGap}px}.home-entries{margin-top:${D.home.entriesTop}px}`,
    `.entry,.h-article{display:flex;align-items:center;gap:${D.entry.gap}px;width:100%;padding:${D.entry.padding}px;border:1px solid ${c.line};border-radius:${line(D.entry.radius)};background:${c.card};color:${c.ink};font:inherit;text-align:left;cursor:pointer}`,
    `.h-article{align-items:flex-start;gap:10px}.entry:hover,.h-article:hover{border-color:${c.hoverBorder};background:${c.paper}}`,
    `.entry-ic,.h-icon{display:grid;place-items:center;flex:0 0 auto;width:${line(D.entry.icon)};height:${line(D.entry.icon)};border-radius:${line(D.entry.iconRadius)};background:${c.accentTint};color:${c.accent}}`,
    `.h-icon{width:${line(D.help.articleIcon)};height:${line(D.help.articleIcon)}}`,
    `.entry-main,.h-main{flex:1;min-width:0}.entry b{display:block;font-size:${D.entry.titleSize}px;font-weight:500}`,
    `.entry small{display:block;margin-top:2px;font-size:${D.entry.subSize}px;line-height:1.35;color:${c.muted}}.chev,.h-chev{margin-left:auto;color:${c.muted};display:flex}`,
    // help + article
    `.help-hero .hero-t{margin:0 0 6px;font-family:${f};font-weight:${D.help.heroWeight};font-size:${D.help.heroSize}px;color:${c.ink}}.help-hero p{margin:0 0 12px;font-size:${T.typography.size.sm}px;line-height:1.5;color:${c.muted}}`,
    `.h-label{margin:14px 0 8px;font:400 ${D.help.labelSize}px/1.5 ${D.monoFamily};text-transform:uppercase;color:${c.muted}}`,
    `.h-title{display:block;font-size:${D.help.titleSize}px;font-weight:500;line-height:1.35}`,
    `.h-empty{padding:24px 10px;text-align:center;color:${c.muted};font-size:${T.typography.size.sm}px;line-height:1.6}`,
    `.h-cta{margin-top:${D.help.ctaTop}px;padding:${D.help.ctaPad}px;border:1px solid ${c.line};border-radius:${line(D.entry.radius)};background:${c.card};text-align:center}`,
    `.h-cta p{margin:0 0 9px;font-size:${T.typography.size.xs}px;color:${c.inkSecondary}}.h-cta .primary{margin-top:0;padding:${D.help.ctaBtnPad};font-size:${D.help.ctaBtnSize}px;line-height:normal}`,
    `.who-out{display:inline-flex;align-items:center;width:auto;margin:0 0 0 8px;padding:0 4px;text-decoration:underline}`,
    `.back{display:inline-flex;align-items:center;gap:6px;width:auto;margin:0 0 12px;padding:7px 11px;border:1px solid ${c.line};border-radius:${line(D.launcher.radius)};background:${c.card};color:${c.inkSecondary};font-family:${f};font-weight:500;font-size:${D.help.backSize}px;cursor:pointer}`,
    `.h-title-big{margin:8px 0 4px;font:500 ${D.help.bigTitle}px/1.35 ${f}}`,
    `.h-body p,.h-body li{font-size:${D.help.bodySize}px;line-height:${D.help.bodyLine};color:${c.ink}}.h-body p{margin:0 0 9px}.h-body ol,.h-body ul{margin:0 0 10px;padding-left:20px}.h-body li{margin-bottom:4px}`,
    // tickets + done + auth
    `.ticket{padding:${D.ticket.pad}px;margin-bottom:${D.ticket.gap}px;border:1px solid ${c.line};border-radius:${line(D.ticket.radius)};background:${c.card}}`,
    `.ticket-top{display:flex;align-items:center;justify-content:space-between;gap:8px}`,
    `.num{font:500 ${D.ticket.numSize}px/1.5 ${D.monoFamily};font-variant-numeric:tabular-nums;color:${c.muted}}`,
    `.badge{display:inline-block;padding:2px 7px;border-radius:${line(D.ticket.badgeRadius)};font-size:${D.ticket.badgeSize}px;font-weight:500;white-space:nowrap}${badges}`,
    `.ticket-sum{margin:8px 0 0;font-size:${D.ticket.sumSize}px;font-weight:500;line-height:1.35;overflow-wrap:anywhere}`,
    `.list{margin-top:14px}.big{margin:8px 0 6px;font-size:${D.done.bigSize}px;font-weight:${D.done.bigWeight}}`,
    `.auth-title{margin:4px 0 6px;font-family:${f};font-weight:${D.auth.titleWeight};font-size:${D.auth.titleSize}px;color:${c.ink}}.auth-sub{margin:0 0 12px;font-size:${D.auth.subSize}px;line-height:1.5;color:${c.inkSecondary}}`,
  ].join("\n");
}
