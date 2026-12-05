---
name: twitch-sesiones-como-app-de-twitch
description: 2026-12-05, SIN TERMINAR — un token de directo pedido con el client id de la app de Android, iOS o tele de Twitch y sin cuenta abre una sesión a la que no llega ni el midroll ni el preroll (tiempo real, escalera completa) cuando se pide desde node o desde una página de twitch.tv sin la extensión; desde el worker de la extensión volvió con anuncio 4 de 4. Qué está medido, qué está descartado, las dos hipótesis que quedaron a medias al apagar Fran el PC, y dónde está el trabajo (rama `app-sessions`).
metadata:
  type: project
---

**De dónde sale.** Con la grabación del directo ya en `main` ([[twitch-la-grabacion-del-directo-como-fuente]]: se
repiten 10-16 s al entrar, o ~12 s parado sin repetir), Fran, 2026-12-05: *"por preferir quiero que el directo continue
a tiempo real y sin cortes"*. Eso solo lo da una sesión en directo sin anuncio cosido. Los tipos de player y la variable
`platform` estaban cerrados ([[twitch-el-midroll-llega-a-todos-los-tokens]]); quedaba cambiar **quién pide** el token.

**Lo medido fuera de la extensión (limpio siempre).** `PlaybackAccessToken` con el client id de una app de Twitch
(`kd1unb4b3q4t58fwlpcbzcbnm76a8fp` Android, `85lcqzxpb9bqu9z6ga1ol55du` iOS, `ue6666qo983tsx6so1t0vnawi233wa` tele;
públicos), sin `Authorization`, sin device id, `playerType: site` y la `platform` de la app; master por
`usher…/api/channel/hls/` con la query mínima. El token dice `show_ads: true, server_ads: true` como todos (44
combinaciones miradas): no se ve en las banderas, se ve en la playlist durante un pod. Con una sesión web anónima de
control al lado que sí recibió el pod entero cada vez:

- reventxz 16:18Z: siete sesiones de app, 0 de 84 lecturas con anuncio. 16:33Z (estricto): Android, iOS y tele,
  abiertas antes y abiertas dentro del pod, 0 marcadores `twitch-stitched-ad`, todo `live`, a 2,6-4,6 s del reloj y 4 s
  más allá del final de la grabación por PTS (el borde del directo).
- teshrak 16:24Z-16:32Z (la web entró en un preroll al abrirse y encadenó ocho minutos de anuncios): las seis, limpias.
- reventxz 17:18Z, nueve variantes de Android (`.cache/arms.mjs`, copiado a la rama): sin cabeceras de navegador, con
  ellas en cada paso y en los tres (`Origin`, `Referer`, UA de Chrome, `Sec-*`), y con la primera lectura dentro del
  pod: **las nueve limpias**.
- reventxz 17:33Z, matriz node / **página de twitch.tv en Chromium sin extensión**: abierta antes y leída siempre,
  abierta antes y primera lectura dentro del pod (+4 s), abierta dentro del pod (+12 s): **las seis limpias**, misma IP
  (IPv4) en los dos sitios; la web abierta dentro del pod desde la página, con anuncio.

**Lo medido dentro de la extensión (con anuncio siempre).** `app:android`/`app:ios`/`app:tv` las primeras de la
cadena: `ads` en reventxz y teshrak 16:47Z (el master iba dentro de la query de la página: `platform=web`, `acmb`
con `ClientApp: twilight`), reventxz 17:03Z (ya con la query mínima) y reventxz 17:48Z (token pedido en el primer poll
del pod, listo en 292 ms). La playlist guardada del 17:03Z: `MEDIA-SEQUENCE:0`, sesión creada en ese segundo, un
`twitch-stitched-ad` de 6,2 s: **una sesión nacida dentro del pod**, igual que las web. En los cuatro el corte lo
sirvió la grabación (`BLOCKED`, 0 s parado), así que no rompe nada, pero no da el tiempo real.

**Descartado como causa:** la identidad (capturado con Playwright: client id correcto, sin `Authorization` ni device
id, el token vuelve `platform=android`, `device=no user=no`), la query de usher (mínima desde las 17:03Z), las
cabeceras del navegador (17:18Z), la IP, las reglas DNR de AdGuard (ninguna toca Twitch), y página frente a node.

**Las dos hipótesis que quedaron a medias** (Fran apagó el PC a las ~17:55Z con las dos pruebas esperando al midroll
de las 18:03Z; no hay resultado):
1. **Ventana de entrada**: una sesión cuya *primera lectura* cae en el primer segundo del pod nace dentro de él; las
   sondas limpias leían de continuo o empezaban a +4 s o más, y la extensión siempre lee por primera vez al empezar
   el pod. La sonda es `test/research/join.mjs` en la rama (abre y lee a +0, +2, +4, +8, +16 s).
2. **Mantenerla viva**: `keepAppAlive` en el worker de la rama lee la playlist de `app:android` cada 8 s desde la
   carga del canal (la primera lectura salió `clean`); falta ver qué contesta en un pod (`verdicts` del corte).
Sin probar: que sea el contexto de worker (blob) y no la página, y que influya lo que la extensión le hace a la
sesión de la página (blancos, master `picture-by-picture` respondido vacío).

**Dónde está.** Rama **`app-sessions`** (subida): `src/twitch/worker.js` con `APP_CLIENTS`, `appAccessToken` (desde
el worker, `credentials: 'omit'`), query de usher propia para esas sesiones, `keepAppAlive` y la espera del primer poll
que acaba con el master de una de app; `test/twitch-playlists.mjs` **a medias (una aserción falla)**; las sondas en
`test/research/`. En `main` solo queda `test/twitch-app-sessions.mjs` (la sonda sin navegador: una web de control y
una sesión por identidad durante un pod). **`main` y el `dist/` de Fran no llevan nada de esto.**

**Why:** es la única vía conocida a tiempo real, y funciona fuera de la extensión; la diferencia con la extensión es
un hecho medido cuatro veces cuya causa no está encontrada. Darlo por hecho (se llegó a escribir como resuelto esa
tarde) habría sido contar una deducción como resultado.

**How to apply:** retomar en la rama. Primero un midroll real con horario (reventxz los tenía cada 15 min ese día:
`:03`, `:18`, `:33`, `:48`): `node test/research/join.mjs reventxz 800` y, con `dist/` de la rama,
`npm run verify -- twitch --seconds=780 --breaks=2 --twitch=reventxz`, y leer `app:android` en `verdicts`. Si la
viva sale `clean`, queda limpiar (quitar lo que no haga falta, arreglar el test, documentar, fusionar) y la grabación
pasa a reserva. Si sale `ads`, bisecar extensión frente a página en el mismo pod (la página puede abrir sesiones con
`page.evaluate` mientras la extensión corre). No fusionar a `main` sin un `clean` dentro de la extensión en un pod
real. Los tokens son anónimos: no llevan la cuenta de Fran; sin sesión el techo es 1080p. Relacionado: [[pendientes]].
