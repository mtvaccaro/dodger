// Mixpanel for the landing page and The Curb: events, session replay and heatmaps. The app loads its own copy
// (src/ui/analytics.ts), which masks the address search. Not loaded on the privacy page (site/privacy/).
//
// It uses the app's anonymous device id (dodger.deviceId) as the distinct id and keeps the same first-touch record as
// src/ui/analytics.ts, so a visit here and a later visit to the app are one person in Mixpanel. The SDK stores its own
// state in localStorage (no cookies), and replays are recorded with the least masking it allows: text, images and
// most inputs are visible; the SDK always masks email, tel, password and hidden fields.
//
// `npm run build` stamps the token in (scripts/site/stamp-token.mjs). Without one, nothing loads or is sent.
;(() => {
  const TOKEN = '%MIXPANEL_TOKEN%'
  const on = /^[0-9a-f]{32}$/.test(TOKEN)
  const ls = (k, v) => {
    try {
      if (v === undefined) return localStorage.getItem(k)
      localStorage.setItem(k, v)
    } catch {}
  }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2))
  let id = ls('dodger.deviceId')
  if (!id) {
    id = uuid()
    ls('dodger.deviceId', id)
  }
  if (!ls('dodger.firstSeen')) ls('dodger.firstSeen', String(Date.now()))

  const q = new URLSearchParams(location.search)
  const utm = {}
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) utm[k] = q.get(k)
  let ref = ''
  try {
    ref = document.referrer ? new URL(document.referrer).hostname : ''
  } catch {}
  if (ref === location.hostname) ref = ''
  let first = null
  try {
    first = JSON.parse(ls('dodger.firstTouch') || 'null')
  } catch {}
  if (!first) {
    first = { first_landing_page: 'landing', first_referrer_domain: ref || null }
    for (const k in utm) first['first_' + k] = utm[k]
    ls('dodger.firstTouch', JSON.stringify(first))
  }
  const path = location.pathname
  const page = path.startsWith('/curb/sweep-clock')
    ? 'sweep_clock'
    : path.startsWith('/curb')
      ? 'curb'
      : path.startsWith('/help')
        ? 'help'
        : 'landing'

  if (on) {
    // Mixpanel's own loader snippet (mixpanel-browser 2.87.0, dist/mixpanel-jslib-snippet.min.js), unchanged.
    // prettier-ignore
    /* eslint-disable */
    (function(e,c){if(!c.__SV){var l,h;window.mixpanel=c;c._i=[];c.init=function(q,r,f){function t(d,a){var g=a.split(".");2==g.length&&(d=d[g[0]],a=g[1]);d[a]=function(){d.push([a].concat(Array.prototype.slice.call(arguments,0)))}}var b=c;"undefined"!==typeof f?b=c[f]=[]:f="mixpanel";b.people=b.people||[];b.toString=function(d){var a="mixpanel";"mixpanel"!==f&&(a+="."+f);d||(a+=" (stub)");return a};b.people.toString=function(){return b.toString(1)+".people (stub)"};l="disable time_event track track_pageview track_links track_forms track_with_groups add_group set_group remove_group register register_once alias unregister identify name_tag set_config reset opt_in_tracking opt_out_tracking object_to_tracking has_opted_in_tracking has_opted_out_tracking clear_opt_in_out_tracking start_batch_senders start_session_recording stop_session_recording people.set people.set_once people.unset people.increment people.append people.union people.track_charge people.clear_charges people.delete_user people.remove".split(" ");
    for(h=0;h<l.length;h++)t(b,l[h]);var n="set set_once union unset remove delete".split(" ");b.get_group=function(){function d(p){a[p]=function(){b.push([g,[p].concat(Array.prototype.slice.call(arguments,0))])}}for(var a={},g=["get_group"].concat(Array.prototype.slice.call(arguments,0)),m=0;m<n.length;m++)d(n[m]);return a};c._i.push([q,r,f])};c.__SV=1.2;var k=e.createElement("script");k.type="text/javascript";k.async=!0;k.src="undefined"!==typeof MIXPANEL_CUSTOM_LIB_URL?MIXPANEL_CUSTOM_LIB_URL:"file:"===
    e.location.protocol&&"//cdn.mxpnl.com/libs/mixpanel-2-latest.min.js".match(/^\/\//)?"https://cdn.mxpnl.com/libs/mixpanel-2-latest.min.js":"//cdn.mxpnl.com/libs/mixpanel-2-latest.min.js";e=e.getElementsByTagName("script")[0];e.parentNode.insertBefore(k,e)}})(document,window.mixpanel||[])
    /* eslint-enable */

    window.mixpanel.init(TOKEN, {
      persistence: 'localStorage',
      autocapture: false,
      track_pageview: false,
      // Session replay for every visit, and heatmaps (clicks, rage and dead clicks, scroll) from those replays.
      record_sessions_percent: 100,
      record_heatmap_data: true,
      // Least masking: show all text and inputs, and don't block images, video or audio.
      record_mask_all_text: false,
      record_mask_all_inputs: false,
      record_block_selector: '',
      record_collect_fonts: true,
    })
    // The app's device id, so landing visits and app use join up; and the first touch on every event.
    window.mixpanel.register({ distinct_id: id, $device_id: id, page, ...first })
  }

  /** Send one event; the device id, page and first touch ride along. */
  window.track = (event, props = {}) => {
    if (on) window.mixpanel.track(event, props)
  }

  track('landing_page_viewed', {
    ...utm,
    referrer_domain: ref || null,
    page_context: location.hash.slice(1) || null,
    // Set when the visitor came from an in-app browser's open-in-Safari sheet (site/index.html): which app.
    from_in_app: q.get('iab'),
  })
  // Every Try Dodger link, with where on the page it was.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="/app/"]')
    if (!a) return
    const where = a.closest('nav, header, footer, section[id]')
    track('try_dodger_clicked', { location: where ? where.id || where.tagName.toLowerCase() : null, utm_source: utm.utm_source })
  })
})()
