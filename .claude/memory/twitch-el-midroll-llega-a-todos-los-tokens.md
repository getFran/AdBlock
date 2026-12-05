---
name: twitch-el-midroll-llega-a-todos-los-tokens
description: Desde ~2026-12-01 el midroll cosido de Twitch llega a la vez a todos los tokens del espectador, `autoplay` incluido: no queda stream limpio y el player pasaba el pod entero congelado sobre segmentos en blanco (32 de 34 midrolls del 4 al 5 de diciembre; Fran lo notó como "se me cortan los directos"). No es la conexión. Ningún tipo de token se libra; la salida que se encontró ese mismo día es otra fuente, la grabación del directo (memoria aparte). Aquí: la evidencia, el parón de 7-17 s o el reinicio al acabar cada corte que era nuestro (`liveAhead`, la cola en la página), y `picture-by-picture`, que salió con anuncio.
metadata:
  type: project
---

**Qué pasó.** Fran, 2026-12-05: *"ultimamente se me cortan bastante los directos de twitch y no se si es mi conexcion,
twitch o el adblock"*. Es Twitch contra el adblock; la conexión quedó descartada con datos.

**La evidencia (registros de `Descargas\AdBlock\`, 1.0.12).** Hasta el 29 de noviembre los midrolls salían
`swapped=N` a 1080p60. Del 4 al 5 de diciembre, 34 midrolls en teshrak, esportmaniacos, toadamarillo, nissaxter y
reventxz: en 32 los **seis tipos de respaldo volvieron con el anuncio cosido desde la primera ronda hasta la última,
`autoplay=ads@360p` incluido** (el tipo de vista previa que desde octubre era inmune), tokens viejos y nuevos por igual.
Sin nada limpio la cadena cae a la playlist de la página con los segmentos de anuncio en blanco: `swapped=0 merged=N
blanked=N`, el player en `Buffering` 80-150 s por corte (`paused=110-170` en las muestras), y los pods son ahora de 4 a
7 anuncios (85-200 s) cada 15 min en los canales con horario. Fuera de los cortes, en 4,3 h de muestras del 4 al 5, el
vídeo no se paró ni un segundo mientras reproducía: **no es la conexión**. (Los dos tramos de 10 min con `ready=0 w=0`
son la pestaña en la portada de Twitch, sin canal.)

**No es solo de Fran ni de esta extensión.** Esa misma semana: Purple #113 ("gets stuck in endless loading until the
unseen ad ends"; su 2.8.1 del 2 de diciembre añadió `site@android` y `picture-by-picture@android`, limpios en la cuenta
de pruebas del autor, y el usuario afectado contestó el 4 que **persiste**: en sus logs `site@android`,
`picture-by-picture@android` y `autoplay` salen `ads`, y solo `picture-by-picture` web salió `clean` en 2 de 3 cortes);
`ryanbr/TwitchAdSolutions` #268 y #270 (vaft y video-swap-new en negro durante el corte, "being rolled out to people in
chunks", "all options have stopped working as of December 1st"). Hallazgo de Purple
`docs/findings/2026-11-27-logged-in-backups.md`: el midroll llega a todas las sesiones del canal a la vez, un token
guardado de antes no se libra y uno nuevo tampoco; quitar `Authorization`, `play_session_id` o `acmb` no da uno limpio.
**`site@android` ya se midió aquí con la cuenta de Fran el 2026-10-24 (ads en 32 de 34 rondas): no volver a probarlo.**

**Lo que sí era nuestro, y se arregló el 2026-12-05.** Con el pod servido desde la playlist de la página, el player
se queda con los números de esa sesión, que el pod empuja por delante de la cuenta real (reventxz 11:33Z: 46 números
de anuncio mientras el directo avanzó 37; debajo del pod Twitch lista el directo en tiempo real desde ~12 s antes de
que acabe, y el player lo empieza a reproducir solo). Dos fallos de numeración al final de cada corte:

- **Al quitar Twitch el pod, `followLiveSequence` renumeraba la página a la cuenta real**: de 4663 entregado a una
  playlist que acababa en 4655, y el player esperaba esos 8 segmentos. 16-17 s de `Buffering` tras el corte de las
  11:33Z y 7 s tras el de las 11:18Z, hasta el pause/play del guardián (`stallRestart why=clock`). La sesión de la
  página es continua por sí sola (4667 → 4668): no había nada que renumerar.
- **En la cola del corte un respaldo volvía limpio y la cadena saltaba a él**, numerado 8 por debajo: `sequenceRestart`
  (F-24) sobre un player que ya estaba reproduciendo el directo de la página (esportmaniacos el día 4, nueve de once
  cortes: `sequence back 3839 -> 3831`).

Arreglo en `src/twitch/worker.js`: `state.liveAhead` (lo que los números del player van por delante de
`LIVE-SEQUENCE`; si la última entrega fue de la página, la página conserva su numeración y la diferencia va ahí; los
respaldos se numeran `liveShift + liveAhead`, y la página que vuelve de un respaldo igual), y la **cola**: con
segmentos en directo detrás del último de anuncio (`summary.liveAfterAds > 0`) y el player en la página, no se pide
ningún respaldo (`b.tail`, evento `pageTail`). Reproducido con las playlists grabadas de tres cortes reales
(`/tmp/replay.mjs`, no commiteado: el worker de la 1.0.12 hace esperar 16 s, 6 s y 16 s; el nuevo, ningún retroceso y
0 peticiones de token en la cola en vez de 60), cubierto en `test/twitch-playlists.mjs` con un Twitch falso, cada
arreglo comprobado por mutación, y visto en vivo ese día en la pasada de Playwright (reventxz 12:03Z, sin sesión: los
siete tipos `ads`, `pageTail`, `pageKept` 5, y el reloj del vídeo sin un parón en los 60 s siguientes al corte).

**El pod congelado: ningún tipo de token lo evita.** La salida llegó esa misma tarde por otro lado, la grabación del
directo ([[twitch-la-grabacion-del-directo-como-fuente]]); donde el canal no tiene grabación, el pod sigue congelado.
En la cadena de tokens lo único añadido es
**`picture-by-picture` como segundo último recurso tras `autoplay`** (360p, nunca fijado), con el master que la propia
página pide 3-14 s antes de cada midroll (`onPbypMaster` lo guardaba para nada y respondía vacío; Purple sí lo usa,
`onChannelPicture`). Es el stream que Twitch enseña en la esquina mientras suena el anuncio. **La primera medida salió mal**: en el
midroll real de la pasada de Playwright de ese mismo día (reventxz 12:03Z, sin sesión iniciada, pod=2, 43 s)
`picture-by-picture(page)=ads@360p` en la primera ronda y `picture-by-picture=ads` (token nuestro) en las demás, igual
que los otros seis. Y `ads` otra vez en los tres midrolls de la tarde (14:03Z, 14:18Z, 14:33Z): 4 de 4 sin sesión. Queda por leer en
la cuenta de Fran (en los logs de la cuenta afectada de Purple salió `clean` en 2 de 3 cortes): el registro lo dice en `verdicts` (`picture-by-picture(page)` = master de la página,
`picture-by-picture` = token nuestro). **Si en sus cortes también sale `ads`, se quita de la cadena**, no se deja.

**Why:** el síntoma ("se corta") no parecía un anuncio porque no se ve ninguno: es la imagen congelada lo que dura el
pod. Y dos de los tres tramos del corte eran de Twitch y uno nuestro; mezclarlos habría llevado a parchear la cadena.

**How to apply:** al leer registros desde el 2026-12-05, `npm run records` enseña `verdicts` (qué contestó cada tipo)
y `tail=N`; `pageKept` al final de un corte servido por la página es lo normal y `pageRebased live` lo es tras uno
servido por respaldos; un `stallRestart` o `sequenceRestart` al acabar un corte ya no debería salir. Si
`picture-by-picture(page)` sale `clean` en los cortes de Fran, la salida es esa (y cabe subirlo de prioridad); si sale
`ads` se quita de la cadena. Para lo que ve durante un pod sin fuente, Fran ya decidió el 2026-12-05: *"no quiero el
aviso durante el corte"*; no volver a proponerlo. Antes de inventar nada, mirar qué han
hecho Purple (`docs/findings`, issues #113-#115) y `ryanbr/TwitchAdSolutions` (su "early release" solo adelanta el
final del corte unos segundos, no da contenido durante el pod). La sonda anónima `test/twitch-ladders.mjs` no sirve
para esto (cada token anónimo abre sesión con su preroll). Relacionado:
[[twitch-live-sequence-y-el-cambio-del-19-de-noviembre]], [[twitch-intercambio-verificado-primer-midroll-real]],
[[twitch-ningun-player-type-garantiza-stream-sin-anuncios]], [[pendientes]].
