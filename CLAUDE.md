# CLAUDE.md — Bloqueador de anuncios para Chrome (Twitch y YouTube)

Extensión de Chrome (Manifest V3) que bloquea anuncios en cualquier web con las listas de AdGuard y
trata aparte YouTube y Twitch. Se distribuye desde GitHub (repo **público** desde el 2026-10-18): un zip
por release que se carga descomprimido; ni Chrome Web Store ni Portainer. **Todo lo que ve otra persona
va en inglés** (README, popup, avisos, notas de release, mensajes de commit); este fichero y las memorias
son notas internas y siguen en español. La infraestructura compartida está en el
`CLAUDE.md` de `Projects`, que se carga solo: **no la dupliques aquí**.

Croquis de decisión: `ProjectKit/ideas/bloqueador-de-anuncios-para-chrome-twitch-y-youtube.md`.
**Léelo antes de proponer arquitectura**: la decisión de hacer este proyecto se tomó con ese
alcance (carcasa que consume piezas mantenidas por otros), no con otro.

## Coordenadas

| | |
|---|---|
| Nombre en Chrome | **getFran AdBlock** (el `name` del manifest; pedido el 2026-10-15) |
| Descripción | «Blocks ads on every website, including YouTube and Twitch.» (2026-10-17, en inglés y simple para que sea distribuible) |
| Icono | `icons/dogwifhatnike.png` (elección de Fran, 2026-10-15); los `icons/icon-{16,32,48,128}.png` están renderizados y commiteados, el build solo los copia. Para cambiarlo, regenerar los cuatro tamaños (recorte cuadrado centrado) y commitearlos |
| Repo | `getFran/AdBlock`, **público** desde el 2026-10-18 (Fran: «lo que tú veas mejor»; antes privado). Historial auditado: sin secretos; `.claude/` y este fichero se quedan dentro |
| Rama | `main` |
| Versión | `1.0.13` en `package.json`, **preparada y sin publicar** (2026-12-05: **la grabación del propio directo como fuente cuando ningún respaldo está limpio**, numeración continua al acabar un corte servido por la playlist de la página, la cola del corte sin saltar a un respaldo y `picture-by-picture` como último recurso, ver "Decisiones"; ni tag ni release hasta ver sus primeros midrolls en la pestaña de Fran, memoria `pendientes` T2-T3; si llega antes el lunes, la Action lo publica todo como 1.0.14). **La última publicada es la 1.0.12** (la publicó la Action el lunes 2026-11-30 solo con listas nuevas: `@adguard/dnr-rulesets` salta por fin de la foto del 13 de octubre a la del 30 de noviembre, 219.289 reglas de red y 16.029 selectores genéricos; AdGuard Base 2.5.8.27 sin cambios en las reglas de YouTube, y uAssets retiró las variantes `yahi`/`inline` de los `rpnt` y `trusted-edit-inbound-object` que el build descarta, `youtube.js` sigue en 36 reglas; aquí `git pull && npm run build` el 2026-12-01; la 1.0.11 se publicó el 2026-11-23 por la noche con `scripts/publish.mjs` desde la sesión, en bypass, tras enseñarle el popup en local y su "está perfecto": la pestaña **What's new** con `CHANGELOG.md`, el punto rojo tras un cambio de versión, y fuera la nota bajo la lista de sitios desactivados; la Action construyó la release con la entrada del changelog en las notas, primera prueba real de esa puerta; la 1.0.10 se publicó ese mismo día a mediodía, también desde la sesión: la hoja cosmética con una regla por selector en vez de bloques `:is()`, que es lo que hacía que Amazon fuese "muy mal" (9,4 s de recálculo de estilos por carga de resultados, ver "Decisiones" y la memoria `cosmetica-is-no-se-indexa-en-blink`), y el chequeo de ese coste en `verify generic`; la 1.0.9 la publicó la Action ese mismo lunes por la mañana solo con listas nuevas: AdGuard Base 2.5.6.60 sin cambios en las reglas de YouTube, y uAssets retiró el bloque de igorslab.de, cambió el dominio del `ima3.js` redirigido y añadió tres `trusted-edit-inbound-object` de YouTube que el build descarta, `youtube.js` sigue en 36 reglas; la 1.0.8 se publicó el 2026-11-21 con `scripts/publish.mjs` desde la sesión, en bypass: la numeración por `EXT-X-TWITCH-LIVE-SEQUENCE` que arregla el "desync" tras cada midroll desde que Twitch cambió la playlist del anuncio el 2026-11-19, ver "Decisiones"; la 1.0.7 la publicó la Action el lunes 2026-11-16 solo con listas nuevas: `@adguard/scriptlets` 2.6.0, AdGuard retiró del Base una regla cosmética de Shorts, uAssets cambió los marcadores del `rpnt` grande que el build descarta, y `youtube.js` sigue en 36 reglas; aquí se cargó con `git pull && npm run build` el 2026-11-19; la 1.0.6 la publicó la Action el lunes 2026-11-09 solo con listas nuevas: los dos scriptlets grandes de YouTube del Base de AdGuard saltan ahora los `playbackContext` que ya traen `vis` o `lactMilliseconds`, uBO comentó una de las dos reglas del snackbar y `youtube.js` sigue en 36 reglas; aquí se cargó con `git pull && npm run build` el 2026-11-12; la 1.0.5 el lunes 2026-11-02 solo con listas nuevas: una regla de YouTube del Base de AdGuard y la pasada de uAssets, que añade un `json-prune-fetch-response` sobre `/resolve_url` y deja `youtube.js` en 36 reglas; la 1.0.4 el 2026-10-31 con `scripts/publish.mjs` desde la sesión, en bypass: el preroll frío que la 1.0.3 dejó 5 min en negro; la 1.0.3 la publicó la Action el lunes 2026-10-26 con las listas nuevas y la espera a los tokens; la 1.0.2 el 2026-10-22 con el `pageRebase`, verificado antes en cuatro cortes reales de caedrel247; la 1.0.1 el 2026-10-21 con la recarga de pestañas al instalar y el reintento de `readScript`; la 1.0.0 el 2026-10-19); la Action construye la del tag (`EXT_VERSION`) |
| Licencia | **GPL-3.0** (`LICENSE`): las listas y scriptlets de AdGuard y uAssets son GPL-3.0; Purple es Apache-2.0 y vaft MIT, atribuidos en `THIRD_PARTY_NOTICES.md`, que va dentro del zip |
| Despliegue | **GitHub Releases**: `.github/workflows/release.yml` publica `getfran-adblock-<versión>.zip` (carpeta `getfran-adblock/` dentro, nombre fijo para descomprimir encima y conservar el ID) al empujar un tag `v*`, y los lunes si hay listas nuevas. En local, `npm run build` deja `dist/` para "Load unpacked" |
| Changelog | `CHANGELOG.md` (inglés, `## <versión> — <fecha>` y viñetas `- `, lo más nuevo arriba; pedido por Fran el 2026-11-23: "un whats new… con lo importante de cada versión"). `scripts/changelog.mjs` lo parsea; el build lo mete en `popup.js` (`__CHANGELOG__`) para la pestaña **What's new** del popup, `release-notes.mjs` abre la release con la entrada de su versión, y **`build:release` falla si la versión no tiene entrada**. La Action de los lunes añade la suya ("Filter lists of <fecha>") con `node scripts/changelog.mjs add` antes de construir. Al publicar a mano: subir `version`, **escribir la entrada**, commit, publish |

## Decisiones tomadas (2026-10-15)

- **Arquitectura de carcasa.** La extensión no reimplementa lógica de bloqueo. El build toma:
  rulesets DNR precompilados y el texto de filtro embebido de `@adguard/dnr-rulesets` (la versión
  del paquete **es** la foto de las listas: va fijada en `package.json`; la excepción son las reglas
  de YouTube del Base, que desde el 2026-10-18 salen de `vendor/adguard-base-youtube.txt`, foto de la
  lista viva que refresca `npm run vendor`, porque el paquete npm va semanas por detrás: 36 días entre
  la release de septiembre y la de octubre y AdGuard toca YouTube cada pocos días), los scriptlets de
  `@adguard/scriptlets`, las reglas de YouTube del filtro Base de AdGuard más la familia
  `json-prune` y las dos reglas cosméticas de `uAssets/filters/quick-fixes.txt` (snapshot en `vendor/`), y para Twitch el hook
  del Worker portado de Purple Ads Blocker (`github.com/arthurbolsoni/Purple-adblock`, **Apache-2.0**,
  no GPL-3: la procedencia está citada en cada fichero de `src/twitch/`).
- **El bloqueo de Twitch es intercambio de stream, portado de Purple** (decidido el 2026-10-15 con el
  dato de la sonda; ficheros de origen: `serviceWorker/src/modules/player/{player,ad-detector,m3u8,
  sequence,blank-segment,ad-break,segments}.ts`, `stream/{master,stream.types}.ts`,
  `twitch/{twitch.service,page-gql}.ts`, `page/{fetch-hook,xhr-hook,player-reload}.ts` y los findings
  de `docs/findings` sobre *sequence numbering*, *backup behind*, *blank segments* y *prewarm*). Al ver
  `twitch-stitched-ad` con segmentos de anuncio en la playlist del player, el worker le sirve la playlist
  del backup limpio de su misma calidad en el orden **site, popout, frontpage, mobile_web, embed** y
  **autoplay** (platform `android`, 360p) como último recurso, y detrás, desde el 2026-12-05, **picture-by-picture** (360p, con el master que pide la propia página antes de cada midroll); y desde ese mismo día, **antes de los dos de 360p, la grabación del propio directo** (ver más abajo); fija el tipo que funcionó y descarta **2 s**
  (Purple: 5; con 5 s el pool de 1080p60 se vaciaba y el player bajaba a 360p cinco veces en un corte,
  2026-10-16) el que venga con segmentos de anuncio. El que solo **anuncia** su corte no se descarta: se
  sirve saneado como el aviso de la página (prefetch, `DISCONTINUITY` y `MAP` del anuncio fuera, `DATERANGE`
  del anuncio fuera) y se le pide token nuevo. Si aun así no hay nada a la calidad del player, o lo que hay
  va **por detrás** del último número entregado (2026-10-18, ibai: los cuatro tokens nuevos un segmento
  atrás y el F-24 reinició el player sin necesidad), se **repite la última playlist** de esa calidad si
  tiene menos de 3 s (`held`), y solo entonces el backup atrasado o `autoplay`: un cambio de resolución
  dentro de la variante es el sospechoso del decodificador atascado. Sin nada, merge por
  `PROGRAM-DATE-TIME` y, para lo que quede, el **blank segment** de Purple (viene de vaft, MIT, aviso en
  el fichero). `MEDIA-SEQUENCE` del backup alineado a la numeración de la página, `EXT-X-MAP` como lo
  hace Purple en el merge. Fuera de un corte las playlists llegan al player sin tocar, **salvo el
  `MEDIA-SEQUENCE`** desde el 2026-10-22: al volver de un corte, la playlist de la página se renumera
  (`pageRebase`, misma alineación por `PROGRAM-DATE-TIME` que la de los backups) para que continúe lo último
  entregado, y ese desplazamiento se mantiene hasta el siguiente master. Motivo: en caedrel247 (segmentos de
  1 s, anuncios de 2 s) la cuenta de la página quedaba 19 números por detrás de los backups tras 76 s de corte
  y el F-24 reiniciaba el player **al final de cada corte** (tres de tres el 2026-10-19). Con segmentos de la
  misma duración a ambos lados el desplazamiento sale 0 y no cambia nada. **Desde la 1.0.8 (2026-11-21) la numeración
  es la de `EXT-X-TWITCH-LIVE-SEQUENCE`, no la de `PROGRAM-DATE-TIME`:** esa etiqueta es la cuenta del propio directo
  (el número del primer segmento de la ventana), igual en todos los tokens (en los backups coincide con su
  `MEDIA-SEQUENCE`, 138 de 138 el 2026-11-20), así que la página se renumera con `LIVE-SEQUENCE − MEDIA-SEQUENCE` en
  cada poll sin anuncio (`followLiveSequence`; durante un corte la ventana está clavada en el pod y se conserva el
  desplazamiento anterior) y los backups con el suyo, que es 0. Motivo: **el 2026-11-19 Twitch cambió la playlist del
  anuncio**: lista el pod entero y, debajo, el contenido en directo con fechas adelantadas lo que dura el pod y números
  que siguen a los del anuncio (su player retoma donde cortó el anuncio en vez de saltar al directo; un pod de 30 s deja
  la sesión de la página 14 números y 26 s por delante de la cuenta real, y se acumula por corte: +14, +29, +42 en la
  pestaña de esportmaniacos del 20). Alineada por fecha, la playlist de la página volvía tras el corte 26 s **por
  detrás** de lo entregado (el espectador volvía a ver lo que los backups acababan de enseñar: el "desync" que Fran notó,
  sin parón ni salto en las muestras porque `t` sigue), y en el siguiente corte los backups salían 6-25 números por
  detrás y el F-24 reiniciaba el player en el primer poll (16 de 42 midrolls del 19 al 21; 0 antes). Con la cuenta de
  Twitch la vuelta es exacta (`pageRebased` con `live: true`) y el primer backup queda a la par. Y **un retroceso de
  hasta 3 números al cambiar de fuente ya no reinicia** (`SEQUENCE_SLACK`, evento `sequenceBack`): son las dos líneas
  prefetch de la página más un poll de desfase, que el directo cubre en dos polls mientras el player tiene en buffer lo
  que precargó. Memoria `twitch-live-sequence-y-el-cambio-del-19-de-noviembre`. **Desde ~el 1 de diciembre
  de 2026 el midroll llega a la vez a todos los tokens del espectador, `autoplay` incluido** (32 de 34 midrolls del 4 al 5
  en cinco canales: los seis tipos `ads` de la primera ronda a la última; esa semana lo mismo en vaft, video-swap-new y
  Purple, cuyo `site@android` de la 2.8.1 tampoco sirve en cuentas afectadas): no queda respaldo limpio, el player pasa
  el pod sobre la playlist de la página con los anuncios en blanco, congelado 80-150 s, y **eso no está resuelto** (Fran,
  el 5: "se me cortan bastante los directos"; no era la conexión). Lo que sí era nuestro y cambió el 2026-12-05 (1.0.13):
  (a) **`liveAhead`**: un player que ha pasado el pod en la playlist de la página tiene los números de esa sesión, que el
  pod empuja por delante de la cuenta real (46 números para 37 de directo); al quitar Twitch el pod la página **conserva su
  numeración** (antes se renumeraba a `LIVE-SEQUENCE`, quedaba 4-9 números por debajo de lo entregado y el player esperaba
  7-17 s hasta el pause/play del guardián), la diferencia se guarda en `liveAhead` y los respaldos se numeran
  `liveShift + liveAhead` (evento `pageKept`; `pageRebased live` sigue siendo lo que sale tras un corte servido por
  respaldos); (b) **la cola del corte**: con segmentos en directo detrás del último de anuncio y el player en la página, no
  se pide ningún respaldo (`tail=N`, evento `pageTail`): el que volvía limpio ahí numeraba 8 por debajo y el F-24 reiniciaba
  un player que ya estaba reproduciendo (esportmaniacos el 4, nueve de once cortes); (c) **`picture-by-picture`** como
  segundo último recurso: `onPbypMaster` guarda el master que pide la página (Purple lo hace en `onChannelPicture`; aquí
  se respondía vacío y se tiraba), **sin verificar en una cuenta afectada**: el registro lo dice en `verdicts`. Memoria
  `twitch-el-midroll-llega-a-todos-los-tokens`. **Y la salida, propia y no de Purple (2026-12-05, tarde; Fran: "haz tú lo
  mismo en paralelo a ver si consigues encontrar tú algo"): la grabación del directo.** Mientras el canal guarda sus
  emisiones, Twitch escribe el directo a la vez como VOD (`stream.archiveVideo`, `RECORDING`; master en
  `usher.ttvnw.net/vod/<id>.m3u8` con los mismos nombres de calidad; cada variante una playlist `EVENT` pública en
  CloudFront, `index-dvr.m3u8`, un segmento de 10 s cada 10 s). No pasa por el cosido de anuncios y es **el mismo medio con
  las mismas marcas de tiempo** (el segmento del directo es un quinto del del VOD, mismo PTS), 10-20 s por detrás. Con
  ningún respaldo limpio de la calidad del player, `serveVod` le da los segmentos más nuevos de la grabación: una
  **discontinuidad** delante del primero (sin ella, en la misma calidad, el player coloca por marca de tiempo y se queda
  parado ~12 s hasta que la grabación le alcanza; con ella lo reproduce entero: **se ven otra vez los últimos 10-16 s** y eso
  es el colchón del resto del pod), fechados **como continuación** (`VOD_SHAPE.pdt = 'next'`; con la fecha real del contenido,
  un primer segmento de hace 21 s daba `Outside live window` en ibai), **una sola numeración para todas las calidades** (el
  player baja un segmento a 480p al entrar; la calidad se empareja por nombre y si no por resolución), la playlist creciendo
  desde el segmento de entrada, y el player ahí hasta que la página suelta el pod, sin pedir tokens entretanto. La vuelta la
  decide `vodExit` por el **reloj del stream** (`mediaStart`: PTS del primer PES de vídeo en TS, `tfdt`/timescale en fMP4,
  leídos de los primeros bytes): el segmento de la página que empieza donde acabó la grabación recibe el número siguiente
  (`liveAhead`); la cuenta `LIVE-SEQUENCE × duración` solo vale en canales de segmentos iguales (en caedrel e ibai falla por
  17 y 6). **Sin grabación que usar el pod es el de antes** (blancos): canal que no archiva (zeling), VOD de suscriptores
  (usher 403: esportmaniacos; la ruta por `seekPreviewsURL` existe y **no se añade sin preguntarle**: es saltarse una
  restricción del canal), más de 40 s por detrás, o 45 s sin crecer. Tres midrolls reales en reventxz ese día (sin sesión,
  720p60, los siete respaldos `ads`): 14:03Z con la primera versión (12 s de buffering al entrar y 74 s seguidos), 14:18Z y
  14:33Z con la discontinuidad: **0 s parado**, buffer entre 2,7 y 12,6 s, vuelta exacta, `verify` => `BLOCKED`. Descartado ese
  día con medida: sesiones anónimas "calientes" (recibieron el midroll entero) y `picture-by-picture` (`ads` en 4 de 4).
  Memoria `twitch-la-grabacion-del-directo-como-fuente`. **Ni recorte de
  segmentos ni proxies.** Pause/play solo si hace falta: cuando el número de secuencia retrocede al
  cambiar de fuente (F-24 de Purple; desde el 2026-10-18 solo si no había playlist reciente que repetir) y,
  desde la página, si el vídeo lleva 6 s parado tras el corte (pause/play y, si sigue, reload suave); desde el
  2026-10-16 el guardián vigila desde el primer poll con anuncio hasta 60 s después del fin y cuenta como
  parado también que los **fotogramas decodificados**
  (`getVideoPlaybackQuality`) dejen de crecer con el reloj corriendo, que es lo que Fran vio como
  "congelado hasta F5". El anuncio client-side (`twitch-maf-ad`) se corta respondiendo
  vacío a `edge.ads.twitch.tv` desde `fetch` y XHR de la página; el Base de AdGuard ya lo bloquea por DNR
  (`||edge.ads.twitch.tv^`, la prueba lo imprime con `testMatchOutcome`) y esto es la segunda capa. Como
  Purple, el master `picture-by-picture` que pide la página se responde vacío y dispara el prewarm de
  tokens; los tokens también se piden al cargar el canal. Sin UI ni ajustes: los valores son los
  defaults de Purple del 2026-10-10. No portado: `forcePopoutToken`, `reloadAfterAd`, la whitelist.
- **Registro automático para revisar un anuncio a posteriori** (2026-10-15, noche). Fran no copia nada
  de la consola: `page.js` muestrea cada segundo el vídeo y la UI de anuncio de Twitch y, 20 s después
  de acabar un corte cosido **solo si no fue limpio** (`breakFlaws`, desde el 2026-10-26: preroll, `held`, merge o
  blanco, backup fuera de la calidad del player, player que dejó de pedir playlist, reinicio, UI de anuncio, error
  de media, reloj o imagen parados sin pausa, o vídeo sin imagen 6 s; hasta entonces caía uno por cada corte,
  también limpio, y con un centenar de cortes limpios ya demostrados a Fran le resultaba tedioso: ahora un fichero
  en la carpeta significa que hay algo que leer, y lo único que tiene que hacer es decir la hora), cuando esa UI
  lleva 3 s visible, o a mano (`window.__adblockTwitch.save()`),
  construye un JSON (muestras, eventos, log, estado del worker y sus últimas 80 playlists: las del
  player, las de los backups y lo entregado; desde el 2026-11-04 cada corte lleva además su propia ventana de muestras,
  de 5 s antes a 30 s después, para que un registro escrito mucho después no lo deje sin ellas; en el registro del propio corte, que cae a los 20 s, van
  cortadas en ese momento y marcadas `samplesPartial`) y lo manda por `bridge.js` (mundo aislado, el único
  con `chrome.runtime` en twitch.tv y en YouTube) al service worker, que lo escribe con `chrome.downloads` (permiso
  `downloads`) en **`Descargas\AdBlock\twitch-<fecha>-<motivo>.json`**. Flujo: Fran dice a qué hora le
  saltó; la sesión lee el fichero más cercano en `C:\Users\javie\Downloads\AdBlock\`. Máximo uno
  automático por minuto; va como data URL con tope de 8 MB (medido el 2026-11-04: `chrome.downloads` acepta 48 MB desde el
  service worker, el límite de 2 MB es de navegación; el tope anterior de 1,2 MB se superaba siempre y el recorte dejaba
  las 80 playlists en las 10 posteriores al corte y las muestras en 300 s). Si se pasa, salen primero las playlists de los
  cortes anteriores, luego las más viejas del worker hasta 10 y luego el log; las muestras y las playlists del último corte
  no se tocan.
- **Interruptor por sitio** (2026-10-16, pedido por Fran tras quedarse Umami a medias). Popup de la
  extensión (`src/popup/`): "Desactivar en <host>" guarda el host en `chrome.storage.local`
  (`disabledSites`, sin `www.`, cubre subdominios) y el service worker lo aplica de dos formas: **los
  content scripts ya no van en el manifest**, los registra `chrome.scripting.registerContentScripts`
  (lista `CONTENT_SCRIPTS` de `build.mjs` inyectada en `background.js`) con `excludeMatches` de los sitios
  desactivados, y por cada sitio una regla DNR dinámica `allowAllRequests` (id 1000+i, prioridad
  10.000.000, `requestDomains`) que deja pasar todo lo de sus frames por encima de cualquier regla
  estática. Al cambiar la lista se recarga la pestaña. **`getfran.dev` viene desactivado de fábrica**: la
  Tracking Protection de AdGuard lleva `||umami.` sin condición de tercero y rompe el panel de Umami
  autoalojado (memoria `adguard-tracking-protection-bloquea-cualquier-host-umami`); la lista no se toca,
  se usa el interruptor. `npm run verify -- generic` lo comprueba sobre `umami.getfran.dev` (19 peticiones
  bloqueadas con todo activo, 0 y sin hoja cosmética con el sitio desactivado). Permisos nuevos:
  `scripting`, `storage`.
- **El popup "Ad blockers are not allowed on YouTube"** (`ytd-enforcement-message-view-model`, botones
  "Allow YouTube Ads" / "Try YouTube Premium"; Fran lo vio el 2026-10-18). Mecanismo, leído en el `base.js`
  de ese día: el player dispara `onAbnormalityDetected` cuando un slot de preroll no se reprodujo o cuando el
  stream SABR le dice que tocaban anuncios y su player response no los trae (`html5_enable_t1_enf_on_sabr`:
  detecta la poda), y la app muestra el popup con la carga que viaja en
  `auxiliaryUi.messageRenderers.enforcementMessageViewModel` de cada player response de una cuenta marcada.
  Dos capas: la regla de AdGuard que anula el manejador (proxy de `Promise.then`, ya en el build) y **cuatro
  reglas locales nuestras** (`build.config.mjs` → `youtube.local`, sintaxis AdGuard, mismo pipeline) que podan
  esa carga del inline, de `JSON.parse`, de `fetch` y de XHR: es lo que los usuarios de uBO aplicaban a mano
  en 2023 y hoy no lleva ninguna lista (comprobado en el Base vivo de AdGuard y en todo uAssets). No se oculta
  por CSS: un `tp-yt-paper-dialog` escondido deja el scroll bloqueado. **Solo sale en cuentas marcadas: con
  perfil nuevo no se reproduce** (seis vídeos seguidos, cargas completas y SPA, sin popup ni pantalla de
  error), así que la evidencia es el registro: `src/youtube/record.js` guarda los últimos 20 `/player` y
  `/next` tal como los manda el servidor (claves, `playabilityStatus`, `auxiliaryUi`, y cualquier subárbol
  cuya clave parezca enforcement; desde el 2026-11-24 también `adBreakHeartbeatParams`, `sabr` y el número de
  `formats`, que es como viaja un anuncio cosido en el stream) y, cuando aparece el popup o la pantalla de error, o
  **desde el 2026-11-24 cuando el player lleva 2 s con `ad-showing` o con su UI de anuncio** (motivo `ad-shown`; Fran
  vio anuncios ese día con las reglas sin cambiar y el `verify` limpio, así que la evidencia tenía que salir de su
  cuenta: el registro lleva `playingId` frente a `videoId` (un anuncio client-side suena con su propio id, uno cosido
  conserva el del vídeo), la `src` del vídeo, la UI visible y los experiment flags de ads/SSAP/SABR/enforcement), escribe
  **`Descargas\AdBlock\youtube-<fecha>-<motivo>.json`** por `bridge.js`. Flujo: Fran dice la hora; la
  sesión lee el fichero. Cómo leer un `ad-shown`: servidor y player con `adPlacements` → fallan las reglas; servidor
  sí y player no con `playingId` distinto → client-side sin podar; sin `adPlacements` y `playingId` igual → cosido
  (SSAP), que ninguna lista quita. Aparte, el otro aviso de esta temporada, el **snackbar** "¿Tienes interrupciones?",
  lo tapaban dos reglas cosméticas de uBO (`quick-fixes.txt`, 2026-10-15) que el build cosmético toma del
  snapshot de uAssets (desde la foto del 2026-11-09 queda una, la de `#toast`: uBO comentó la de `.ytSnackbarContainerOpened`); el player no se bloquea porque la regla de AdGuard reescribe cada `/player`
  (`params=eAFgAQ`; comprobado con un hook de `TextEncoder.encode`, que es por donde sale el cuerpo:
  Playwright lo ve como `postData` nulo) y el servidor ya no devuelve `adPlacements`. Memoria
  `youtube-popup-enforcement-y-listas-vivas`.
- **Distribución por GitHub, sin nada de depuración en lo que se reparte (2026-10-18).** Fran quería repartirla
  desde su repo y que la extensión avisara de versiones nuevas. Piezas: (1) `npm run build:release` (`--release`,
  `define __RELEASE__` + `minifySyntax` para que esbuild pode las ramas): sin registro de Twitch ni de YouTube, sin
  `bridge.js`, sin consola, sin `window.__adblockTwitch`/`__adblockYoutube` ni exports del worker, sin
  `getfran.dev` desactivado de fábrica (eso es solo del build de desarrollo), y el manifest sin `downloads` ni
  `declarativeNetRequestFeedback`; el build de desarrollo sigue igual que antes. El worker lee `__RELEASE__` con
  `typeof` porque `test/twitch-playlists.mjs` lo ejecuta sin bundlear. (2) **Aviso de versión:** el service worker
  pide `github.com/getFran/AdBlock/releases/latest` una vez al día (`chrome.alarms`, permiso sin aviso) y lee la
  versión de la URL final (`/releases/tag/vX.Y.Z`: sin API ni cuota); si es mayor que la del manifest, badge rojo
  `NEW` y el popup enlaza la release; el popup también comprueba al abrirse (con 6 h de margen) y tiene "Check for
  updates". (3) **Action** `release.yml`: con un tag `v*` construye esa versión; los lunes instala
  `@adguard/*@latest`, `npm run vendor`, y si algo cambió (ignorando la fecha de los encabezados) commitea a
  `main`, sube el patch, etiqueta y publica; si no, no hace nada. (4) **GPL-3.0** por las listas. (5) Popup en
  inglés. `npm run smoke` carga `dist/` en Playwright y comprueba manifest, permisos, content scripts, alarma y que
  los globales no estén en la release. **El icono se queda como está** (decidido el 2026-10-24): es el meme
  dogwifhat y sus derechos no están claros, se le planteó en un repo público y dijo que no lo cambia. No volver a
  proponerlo.
- **Toolchain:** Node ≥ 22 (en la máquina hay 24) con esbuild. Fuente en `src/` en JavaScript
  plano; `build.mjs` genera `dist/` (ignorado en git). `npm run build` funciona desde un clon limpio
  con solo `npm install`: no descarga nada de la red.
- **Los scripts de MAIN world van declarados en el manifest con `run_at: document_start`**, nunca
  inyectados desde el service worker (ver memoria `mv3-main-world-document-start…`).
- **CSS cosmético por `document.adoptedStyleSheets`**, no con `<style>`: la CSP de la página no
  puede bloquear el CSSOM. `<style>` queda de fallback. **Y una regla por selector, nunca
  `:is(a,b,c…){display:none}`** (2026-11-23, 1.0.10): Blink no indexa por id/clase una regla cuyo último compuesto
  es una lista `:is()`, así que cada elemento se comparaba con los 16.006 selectores genéricos en cada recálculo
  de estilos; en los resultados de amazon.es (25.000 nodos) eran 800 ms por recálculo y 9,4 s por carga (0,27 s
  con el sitio desactivado), y Fran lo notó como "Amazon va muy mal". Con reglas sueltas, 17 ms y 0,6 s; un
  selector que Chromium rechace solo se pierde él. Memoria `cosmetica-is-no-se-indexa-en-blink`.
- **Los selectores por dominio van en cubos JSON (`dist/cosmetic/bucket-N.json`) que el runtime
  pide por `fetch`**, no como content scripts con match patterns: se probó y 53.000 patrones en el
  manifest dejaban Chromium sin arrancar durante minutos. Con JSON arranca en 2 s.
- **Sin Extended CSS todavía:** las reglas `#?#` y las pseudo-clases `:contains()`, `:upward()`,
  `:matches-css()`… se descartan en el build (unas 5.300). `:has()` sí entra porque es CSS nativo.
  Si hace falta, `@adguard/extended-css` es la pieza.

## Cómo funciona

```
build.mjs        lee build.config.mjs y escribe dist/:
  rulesets/      ruleset_<id>.json de AdGuard sin su regla de metadatos (el Base pesa 20 MB con ella)
  cosmetic/      runtime.js (selectores genéricos + runtime) y bucket-N.json (por dominio)
  youtube.js     MAIN world: 36 reglas compiladas (27 del Base de AdGuard, 5 de uAssets, 4 locales) y el registro
                 (src/youtube/record.js: últimos /player y /next tal como llegan, popup, pantalla de error y anuncio reproducido)
  twitch.js      MAIN world: hook de Worker/fetch/XHR de la página con src/twitch/worker.js inlined (el bloqueo)
  bridge.js      ISOLATED (twitch.tv y YouTube), SOLO build de desarrollo: relé página -> service worker de los registros
  background.js  service worker: registra los content scripts (con los sitios desactivados excluidos), aplica las reglas
                 allowAllRequests del interruptor, comprueba a diario si hay release nueva (badge NEW) y, en desarrollo,
                 escribe los registros de Twitch/YouTube (chrome.downloads -> Descargas\AdBlock\) y da diagnóstico a verify
  popup.html/js  dos pestañas (en inglés): "This site" (el interruptor por sitio) y "What's new" (CHANGELOG.md parseado en el
                 build, la versión instalada marcada, punto rojo en la pestaña la primera vez tras un cambio de versión:
                 background.js guarda `whatsNew` en onInstalled), más el aviso de versión nueva
  icons/         el perro con el gorro, en 16/32/48/128
  LICENSE, THIRD_PARTY_NOTICES.md   copiados del repo: van dentro del zip
  manifest.json
```

- **Red:** 8 rulesets habilitados por defecto (Base, Tracking Protection, Spanish/Portuguese, URL
  Tracking, Cookie Notices, Popups, Other Annoyances, Widgets): 219.289 reglas y 179 regex. Chrome
  garantiza 30.000 estáticas por extensión más un fondo común de 300.000 y 1.000 regex; el build
  imprime los totales y aborta si pasa de las 1.000 regex. Si otra extensión con DNR compite por el
  fondo, el service worker lo dice al instalar (`missing`).
- **Cosmético:** 16.029 selectores genéricos inyectados en el acto a `document_start` (una regla
  `display:none!important` por selector, ver "Decisiones"); después
  el cubo del dominio (hash de las dos últimas etiquetas del host, `src/lib/hash.js`) con sus
  selectores, sus reglas `#$#` y sus excepciones `#@#`, que también se restan de la hoja genérica.
  Al cubo de `youtube.com` entran además las reglas `##` de los hosts de YouTube de
  `vendor/uassets-quick-fixes.txt` (las del snackbar del aviso); el build dice cuántas.
- **YouTube:** `json-prune` sobre `JSON.parse`/`Response.json`, `json-prune-fetch-response`,
  `json-prune-xhr-response`, `set-constant` para el `ytInitialPlayerResponse` inline, las
  contramedidas (`onAbnormalityDetected`, iframe `about:blank`, temporizador de 17 s)… todo
  compilado en build; `src/youtube/main.js` solo decide qué reglas aplican por hostname. Las
  excepciones `#@%#` del propio Base se respetan. De uAssets solo entran los scriptlets que
  `@adguard/scriptlets` implementa; el resto (`rpnt`, `trusted-*`) se descarta y el build lo lista.
  **El panel "Errores" de `chrome://extensions` muestra "Blocked script execution in 'about:blank' because
  the document's frame is sandboxed…" con la pila en `youtube.js` (`Reflect.apply` del proxy de
  `Node.prototype.appendChild`, regla del Base de AdGuard):** es YouTube insertando su propio iframe
  `about:blank` con `sandbox` sin `allow-scripts`; Chrome lo atribuye a la extensión porque la regla
  intercepta `appendChild` y nuestro frame está en la pila. Sin efecto (la prueba `youtube` pasa); no se
  arregla desde el trap porque el aviso salta dentro del `appendChild` original. Visto el 2026-10-17.
- **Twitch (bloqueo):** `src/twitch/page.js` reemplaza `window.Worker`, lee el script del worker del
  player con XHR síncrono y lo recrea como blob con `src/twitch/worker.js` delante; nada nuestro llega
  al worker antes del primer `postMessage` del player (Purple vio morir el worker si llegaba antes). El
  worker es dueño de `self.fetch`: el master de usher fija canal, URL y variantes y pide un token por
  tipo de backup (prewarm); cada media playlist del player pasa por `playlistFor`: `NONE` → intacta;
  `MARKED_LIVE` (maf-ad o corte anunciado tras el último segmento) → intacta salvo las líneas prefetch
  que apuntan al anuncio, cuyas URIs se responden en blanco; `SSAI` → cadena de backups (el primero
  solo, el resto en paralelo), playlist entera del primero limpio con `MEDIA-SEQUENCE` en la cuenta de `LIVE-SEQUENCE` (desde la 1.0.8; antes alineado por `PROGRAM-DATE-TIME`) más `liveAhead` (desde la 1.0.13), si no hay ninguno la **grabación del directo** (`serveVod`: sus segmentos más nuevos tras una discontinuidad, la vuelta por el reloj del stream), o
  merge + blank donde no hay grabación; en la cola del pod (directo listado detrás del anuncio) un player que está en la página se queda en ella. Las `DATERANGE` del anuncio se quitan de lo que se entrega editado (si no, la UI de
  anuncio arranca igual). Las peticiones GQL las ejecuta la página con su `fetch` original y sus
  cabeceras (`Client-Integrity`, `X-Device-Id`, `Authorization`…). Evidencia: consola bajo
  `[AdBlock/twitch]` (página) y `[AdBlock/twitch:worker]`, y `window.__adblockTwitch` (`breaks`,
  `breakEnds`, `events`, `blankUris`, `csaiBlocked`, `restarts`, `samples`, `saves`, `log`), y el registro
  JSON que cae en `Descargas\AdBlock\` tras un corte o al verse la UI de anuncio. Las piezas puras (detector,
  merge, blank, secuencia, variantes) se exportan en `self.__adblockTwitchWorker` para
  `test/twitch-playlists.mjs`. Dato de la sonda que decidió esto: memoria
  `twitch-sonda-corte-cosido-real-y-los-siete-backups-limpios`.

## Comandos

| | |
|---|---|
| `npm run build` | regenera `dist/` (≈1 s), build de desarrollo: registros, diagnóstico, consola |
| `npm run build:release` | el `dist/` que se reparte: sin nada de eso (`EXT_VERSION=1.2.3` fija la versión) |
| `npm test` | `test/twitch-playlists.mjs`: las piezas puras del worker, sin navegador |
| `npm run records -- [--since=YYYY-MM-DD] [--verbose]` | `test/twitch-records.mjs`: resume cada corte de los registros de `Descargas\AdBlock\` (cadena de backups, `held`/`merged`/`blanked`, reinicios del guardián y del worker (`workerRestarts`, el F-24; hasta el 2026-11-21 ni el resumen ni `breakFlaws` los contaban, y 16 midrolls reiniciaron el player sin dejar registro propio), `pageRebased`/`pageKept`, desde el 2026-12-05 `verdicts` (qué contestó cada tipo de respaldo en el corte; `picture-by-picture(page)` es el master de la propia página), `tail=N`, `recording=N` (polls servidos por la grabación) con `vodUsed` (`again` = segundos que se repiten al entrar) y `vodExit` (`corrected` = lo que el reloj corrigió a la cuenta), y sobre las muestras: parones de reloj o de imagen, anchura, UI de anuncio). Cada registro lleva todos los cortes de su pestaña, cada uno con su ventana de muestras (desde el 2026-11-04; antes solo los 300 s finales de la pestaña, y un corte limpio leído del registro de otro 20 min después salía `NONE in window`): cada corte se lee del primer registro que lo contiene. Es lo primero que se lanza cuando Fran trae registros nuevos |
| `npm run smoke` | carga `dist/` en el Chromium de Playwright y comprueba manifest, permisos, content scripts, alarma y globales (vale para los dos builds; `ADBLOCK_DIST=<carpeta>` prueba un zip descomprimido) |
| `npm run probe -- [--twitch=<canal>] [--seconds=90] [--pip] [--navigate] [--race]` | abre un directo con el build de `dist/` (o `ADBLOCK_DIST`) y dice si el hook del worker está activo **sin depender de los globales** (los masters de usher: los tokens de respaldo solo se piden si nuestro worker corre), si el vídeo avanza y si sale la UI de anuncio; `--pip` y `--navigate` ejercitan el picture-in-picture y el mini-player. Es la única forma de probar la release en Twitch |
| `node test/twitch-recording.mjs --twitch=<canal> [--pin=720p60] [--break=60] [--shape=<json>]` | ¿acepta el player la grabación del directo? Carga `dist/` (desarrollo) en Playwright, deja reproducir, pide un **corte falso** al worker (`window.__adblockTwitch.fakeBreak(segundos[, forma])`: cada poll se responde con la grabación como en un pod sin respaldo limpio) y muestrea el vídeo dos veces por segundo en la entrada, el tramo y la vuelta: parones, rangos de buffer, segmentos pedidos, errores del player. `--pin` fija la calidad (el caso de quien la ha elegido: sin cambio de calidad al entrar). No espera a un midroll: es la forma de iterar |
| `node test/twitch-recording-clock.mjs <canal>...` | sin navegador: ¿tiene el canal grabación (`archiveVideo`, o 403, o nada), dónde empiezan sus últimos segmentos y los del directo según `mediaStart`, y qué segmento del directo sigue al último de la grabación por el reloj frente a la cuenta por número. Lo primero que se lanza si la fuente deja de servir |
| `node test/twitch-ladders.mjs [--twitch=<canal>]` | qué escalera de calidad da cada `player_type` x `platform`, pidiendo un token de cada uno a la vez (sin navegador: PlaybackAccessToken contesta anónimo). Contestó el 2026-10-24 que el techo de 360p es del tipo de player, no de la plataforma. `--watch=<s>` mantiene una sesión abierta y, al empezar un corte, pide todas las combinaciones a la vez; ojo que una sesión nueva puede recibir su propio preroll y confundir la lectura |
| `npm run vendor` | refresca `vendor/uassets-quick-fixes.txt` (GitHub) y `vendor/adguard-base-youtube.txt` (las reglas de YouTube de la lista Base viva de AdGuard); commitéalos |
| `npm run verify -- generic\|youtube\|twitch\|all` | carga `dist/` (o `ADBLOCK_DIST=<carpeta>`, un zip de release descomprimido, desde el 2026-11-24: sin diagnóstico del worker ni globales, así que el interruptor por sitio se salta y la prueba es lo que enseñan las páginas; la 1.0.11 salió limpia en YouTube así) en un Chromium con Playwright y comprueba en páginas reales (`generic` incluye el interruptor por sitio sobre umami.getfran.dev y el coste de la hoja cosmética en los resultados de amazon.es: recálculo de estilos por CDP, "TOO SLOW" por encima de 1,5 s, ~0,6 s desde la 1.0.10; `youtube` comprueba las reglas anti-popup, los selectores del snackbar y que el registro llega a `Descargas\AdBlock\`) |
| `npm run verify -- twitch --seconds=900 --twitch=<canal>[,<canal>...] [--breaks=2]` | vigila cada canal hasta 900 s y para 30 s después del primer corte cosido completo (`--breaks=2` sigue hasta el segundo: una sesión nueva suele abrir con preroll y el que interesa es el midroll); imprime por corte backups usados, URIs de anuncio en la red, parón más largo, UI de anuncio y si el vídeo sigue tras el corte |
| `node test/twitch-playlists.mjs` | comprobaciones sin navegador de las piezas puras del worker sobre playlists sintéticas |

**Actualizar las listas** = `npm install @adguard/dnr-rulesets@latest @adguard/scriptlets@latest`,
`npm run vendor`, `npm run build`, recargar en `chrome://extensions`. **La Action lo hace sola los lunes** y publica
release si algo cambió (commit de `github-actions[bot]` en `main`: hay que hacer `git pull` antes de tocar nada).
**En este PC va el build de desarrollo cargado desde `dist/`, no el zip**: cuando a Fran le salga el badge `NEW` aquí
(la primera vez, la 1.0.3 del lunes 2026-10-26), lo que toca es `git pull && npm run build` y recargar en
`chrome://extensions`, nunca descargar la release, que no lleva registros ni diagnóstico. **La ID de una extensión sin
empaquetar es el hash de su ruta absoluta y Chrome la guarda con la ruta**: al renombrar la carpeta paraguas (`PyCharm
Projects` → `Projects`, 2026-10-30) Chrome no encontró `dist/` en el siguiente arranque y la quitó de la lista sin aviso
(Fran la vio desaparecer el 2026-10-31). Se vuelve a cargar con "Load unpacked" desde
`C:\Users\javie\Desktop\Projects\AdBlock\dist`, con ID nueva: el storage empieza de cero (`getfran.dev` se siembra solo;
lo desactivado a mano, `pem.lol` entonces, se vuelve a marcar) y hay que fijarla otra vez en la barra. Si la carpeta
vuelve a moverse, avisar antes y recargarla después.
Para publicar a mano una versión: subir `version` en `package.json`, **añadir su entrada en `CHANGELOG.md`** (sin ella el
build de la Action falla y no hay release), commit, y `node scripts/publish.mjs <PAT>`
(idempotente: hace público el repo si aún no lo es, crea y empuja el tag, espera la Action y enseña la release; el
token va por argumento, nunca en el repo). **El clasificador de auto mode deniega hacer público el repo y empujar
tags** («Create Public Surface») aunque esté autorizado aquí: ese script lo lanza Fran con
`! node scripts/publish.mjs <PAT>`. Si YouTube o Twitch se
rompen, eso es lo primero: la carcasa se arregla con un build, no investigando. **Para YouTube basta
`npm run vendor && npm run build`**: trae las reglas de hoy de AdGuard (lista viva) y de uBO sin
esperar a que AdGuard publique el paquete npm, que tarda semanas.

**Verificación:** `test/verify.mjs` usa el Chromium de Playwright (`--channel=chromium`, que sí
trae H.264/AAC, comprobado) porque el Chrome de marca ≥ 137 ignora `--load-extension` y Edge no
está instalado. Cada ejecución parte de un perfil nuevo en `test/profiles/` (ignorado). Un check
que no ve anuncio lo dice tal cual: en YouTube la prueba que vale es que el player response llegue
sin `adPlacements` (sin la extensión trae 1), no "no vi anuncio".

**Un corte cosido no se puede provocar:** sale cuando Twitch lo mete (en `auronplay` tardó 5 min el
2026-10-15 por la mañana; esa misma tarde, 2 h 20 min y 23 cargas sin ninguno). Si en la pasada no sale
ninguno, la prueba lo dice tal cual; hay que repetir con otros canales grandes (`--twitch=a,b,c`). **Siete
midrolls reales del 2026-10-16 al 18** (memoria `twitch-intercambio-verificado-primer-midroll-real`): playlists
limpias en todos, pero en uno de 84 s la cadena cayó cinco veces a 360p y **Fran vio la imagen congelada
hasta pulsar F5** con el reloj corriendo: `currentTime` no detecta un decodificador atascado, por eso las
muestras llevan `frames`, el guardián reinicia también por imagen parada y `verify` cuenta "picture frozen"
como fallo; el cuarto, ya con fotogramas, se vio perfecto, y los tres siguientes (ohnepixel 74 s, ibai 107 s y
52 s, todos a 1080p60) limpios: el único artefacto fue un reinicio por retroceso de secuencia con los backups un
número atrás, cubierto desde el 18 con el `held`. **Doce más del 2026-10-18 (tarde) al 22** (ibai, caedrel y
caedrel247, todos a 1080p60; las nueve de caedrel del 22 ya con la 1.0.1): todos los polls con anuncio
intercambiados a la calidad del player, sin `held`, sin 360p, sin parón de reloj ni de imagen, sin UI de anuncio;
el único artefacto fue el reinicio al final de cada corte de caedrel247 (segmentos de 1 s) que arregla el
`pageRebase`, verificado esa misma tarde en cuatro cortes de caedrel247 con la 1.0.2 (renumerado +11/+11/+20/+5
al acabar cada uno, ningún reinicio, `t` y fotogramas sin saltos). **Catorce más el 23** (jaimemellado_, 1080p60,
1.0.2): doce limpios del todo; en los tres cortes de varios pods, al arrancar el segundo pod **los cinco tipos web
volvieron con anuncio a la vez** (un token pedido con el pod en marcha se une a él y trae el anuncio cosido, y los
que ya estaban lo reciben igual): una vez lo cubrió el `held`, y dos veces agotó sus 3 s y el player vio `autoplay`
360p durante 6 s y 40 s, con 1 s de buffering al cambiar, sin reinicio, sin parón y sin UI de anuncio. Es el último
recurso por diseño (contenido a 360p antes que pantalla en negro): en ese tramo no existe sesión a 1080p sin
anuncio, el worker lo comprobó pidiendo los cinco tokens cada 3-4 s. Hasta el 26, un registro caía en `Descargas\AdBlock\`
tras **cada** corte, también cuando iba bien; desde el 26 solo si el corte no fue limpio. **Quince más en ibai** del 23 por la tarde al 24 de madrugada (1080p60, 1.0.2,
siete horas seguidas): el lote más limpio hasta hoy, todos los polls intercambiados a 1080p60, sin `held`, sin
`offQuality`, sin reinicios y sin parones, con solo 1-5 cambios de fuente por corte. **Seis más en champi14 el 24**,
todos limpios, con los de 3 y 6 pods limpios del todo: que el segundo pod cosa el anuncio en los cinco tokens web a
la vez depende del canal, no del número de pods. Uno de ellos, **el primero a 720p60** (11:19, 52 s, con el player
bajado a mano), cierra la otra duda: los masters de los backups ofrecían `1080p60/720p60/480p/360p/160p` y el worker
sirvió `site@720p60` y `popout@720p60` los 30 polls, 0 `offQuality`, las 77 muestras a 1280 px sin parones. La cadena
empareja la calidad del player, no coge la mejor. **Dos más esa tarde lo rematan**: otro a 720p60 (11:45, 27/27) y
**el de 480p** (12:36, 52 s, 31/31 `swapped` a 480p con shift +5 constante, 0 `held`, 0 `offQuality`, las 77 muestras
a 852 px y 30 fps, sin reinicio ni parones). El emparejamiento de calidad queda probado en los tres escalones. **Y el preroll con el player
ya en 1080p60** (12:52, jaimemellado_, 39 s) mide lo que cuesta el techo de `autoplay`: los cinco tokens web nacen
con el anuncio cosido, solo `autoplay@360p30` está limpio, y el espectador ve **~31 s de los 39 a 360p y 30 fps**
antes de que `site` vuelva limpio a 1080p60, eso sí sin parón, sin reinicio y sin UI de anuncio (20/20 `swapped`,
rebase +1444). **No tiene arreglo, y esto quedó cerrado el 2026-10-24: no hace falta volver a mirarlo.** Con
`test/twitch-ladders.mjs` se vio que el techo de 360p es del **tipo de player** y no de la plataforma (`autoplay` y
`picture-by-picture` capados en web, android e ios por igual; los cinco tipos principales con la escalera entera en
las tres), así que `site` en android parecía la salida. No lo es: pedido junto a los demás durante dos cortes reales
volvió `ads@1080p60` en **32 de 34 rondas** mientras `autoplay` estaba limpio en las 34. **El techo de 360p y la
inmunidad al pod son la misma propiedad de los tipos de vista previa.** Lo que decide no es la plataforma: un token
creado mientras hay un anuncio en marcha se une a él. Por eso los cortes con tokens ya calientes salen impecables y
los que obligan a crear sesiones durante el anuncio (una carga de página, o un pod que contamina lo que había) acaban
en `autoplay` a 360p, y en una carga no hay nada caliente por definición. **Y el primer PREROLL de carga** (trackingthepros, 24, 51 s): toda sesión que
empieza durante el pod nace dentro de él, así que los cinco tokens web vuelven con anuncio y solo `autoplay@360p`
está limpio los primeros 31 s, hasta que `site` vuelve a 1080p60; el player arrancaba en 360p por su cuenta y no se
notó, pero `autoplay` no pasa de 360p y el `held` no cubre un arranque en frío. Al acabar, la página devuelve su
playlist numerada en **27** mientras el player sostiene **15537** (la página numera desde la sesión, los backups desde
el principio de la emisión, mismo `PROGRAM-DATE-TIME`) y el `pageRebase` la renumera **+15510** sin reinicio: el
rebase del 22 no era un apaño para caedrel247, es lo que hace que un preroll funcione. El `PlayerError
MasterPlaylist "not a valid M3U8"` de cada corte es el master `picture-by-picture` respondido vacío a propósito, lo
acusa el mini player y no el principal. **Y el preroll con pantalla en negro** (25, jaimemellado_, 16:09Z, al cambiar de
canal; es el único corte en negro de los ~100 del 24 al 26): la primera playlist del player llegó 800 ms después del
master y 335 ms **antes** que cualquier master de respaldo, así que la cadena no tenía nada y entregó la playlist de la
página con sus tres segmentos en blanco; el player recién creado no arrancó ni volvió a pedir playlist (en pausa, sin
imagen, `polls=1` en 39 s) y el guardián no toca un vídeo en pausa, porque eso es lo que hace Fran a mano: 38 s en
negro hasta que cambió de canal y volvió. Desde el 26, un poll con anuncio sin ningún master de respaldo almacenado
espera hasta 2,5 s a los tokens en vuelo (`awaitBackupMasters`; sale `no backup master yet: waited N ms` en el log del
worker) antes de decidir. **El preroll real llegó el 31 (jaimemellado_, 13:04Z, al cambiar de canal desde knekro, con la
1.0.3) y volvió a quedarse en negro, 5 min 20 s**: la espera resolvía con el **primer** master, que fue `popout` a los
132 ms, nacido dentro del pod como todo token web pedido durante un anuncio, y los otros cinco (incluido `autoplay`, el
único que un corte frío puede usar) llegaron entre 0 y 290 ms después, cuando la cadena ya había leído el almacén y los
dio por `no-master`; con `popout=ads` y nada más, entregó la playlist de la página con sus tres segmentos en blanco, y el
player recién creado pidió el primero (`blankAnswered=1`), no arrancó (`readyState` 0, `t` 0, sin fotogramas, 0 px,
`playerState` Buffering) y no volvió a pedir playlist hasta que el propio Twitch se reinició con `PlayerRecoverableError
"Outside live window"` a los 320 s, justo al volver Fran a la pestaña (la dejó a los 2,5 min). **El blanco no vale para
un player frío por construcción**: es un init segment fMP4 sin muestras, y un player al que no se le ha añadido nada ni
llama a `play` ni vuelve a pedir. Tres capas desde el 31 (1.0.4): la espera termina cuando **todos** los tokens se
resuelven o cuando llega el master de `autoplay`, nunca con el primer master web; un player al que no se le ha entregado
nada desde su master (`state.delivered` nulo: primera playlist de una carga o de un reload) **no recibe blancos**, sino
la playlist tal cual vino con el anuncio (`passed=N` en el corte, evento `adPassedThrough`: unos segundos de anuncio y al
siguiente poll ya hay backups); y el guardián trata como parón un vídeo sin datos (`readyState` 0, reloj a 0, sin
fotogramas) aunque figure en pausa, porque un vídeo pausado por el espectador sigue cargando y su `readyState` sube
(motivo `no data`). Con esto, ese preroll habría arrancado en `autoplay` 360p a los ~170 ms y pasado a `site` 1080p60 al
acabar el pod. **El siguiente preroll real llegó el 5 de noviembre (zeling, 09:06Z, carga de canal, 42 s, 1.0.5) y salió
bien sin tocar esas tres capas**: los seis masters de respaldo estuvieron listos a los 530 ms del master de usher, 240 ms
**antes** de la primera playlist del player, así que la cadena tenía `autoplay` limpio desde el poll 1 (23/23 `swapped`,
0 `held`, 0 blancos, 0 `passed`, sin espera) y lo entregó 840 ms después del poll (`site` primero, 720 ms y con anuncio;
los otros cinco en paralelo). Primera imagen a los ~4 s de cargar la página; los 42 s a 360p y 30 fps porque el player
subió él solo a 1080p60 a los 4 s y cada token web pedido durante el pod volvió con el anuncio (el techo de `autoplay`,
cerrado el 24); al acabar, `pageRebase` +3196 sin reinicio y 1080p60 a 60 fps dos segundos después, sin negro, sin pausa y
sin parón. Quién gana la carrera entre tokens y primera playlist lo decide cada carga (el 31 la playlist llegó 800 ms tras
el master y antes que cualquier token; hoy los tokens a los 530 ms y la playlist a los 650 ms): el pase del anuncio y la
espera siguen sin ejercitarse en vivo. **Ese registro lo leyó mal `npm run records`: `offQuality=0`**, porque comparaba
con la calidad con que empezó el corte (360p) y el player ya iba a 1080p60; desde el 5 cada entrada de `backups` lleva la
calidad del player en ese momento (`player`), la cadena sale `autoplay@360p for 1080p60` y `breakFlaws` cuenta con ella.
Y el registro de un corte nunca llevaba sus propias `samples` (se adjuntan a los 30 s del fin y el registro cae a los 20):
desde el 5 van cortadas en el momento de guardar, con `samplesPartial: true`. **Catorce midrolls más ese mismo día 5**
(zeling ×11 y reventxz ×3, 1080p60; la pestaña de zeling desde las 09:30Z con el build de `1f9ae0a`): 0 reinicios, 0 UI de
anuncio, 0 parones de reloj o imagen (solo un buffering de menos de 1 s al cambiar de fuente), diez limpios del todo. En
los otros cuatro, todos de zeling (09:08, 09:34, 10:25 y 11:22Z, pod=1 y pod=2), el backup en uso **anunció su propio
corte entre 17 y 23 s después de empezar el de la página** y en la ronda siguiente los cinco tipos web venían con anuncio:
tres `held` (0,3 / 1,2 / 2,3 s) y luego `autoplay` 360p hasta que acabó el corte de la página, con el worker probando un
tipo web cada 2 s y todos `ads@1080p60`. Coste: **48, 32 y 20 s a 360p** (el cuarto con la pestaña en segundo plano y el
player ya en 360p). Es el caso sin palanca del 24, ahora también con un solo pod: la cadena ya hace lo único que puede.
**Para leer registros de una pestaña en segundo plano:** el player de Twitch baja solo a 360p (reventxz 09:19Z, 30 s a
360p con `hidden=35`; zeling desde las 10:46Z), Chrome deja de decodificar (fotogramas constantes con el reloj corriendo) y
el muestreador cae a 1-2 muestras por minuto (`samples=1-2`, `hidden`): nada de eso es un parón ni un `offQuality`. Esa
tanda verificó además la ventana de muestras por corte (los limpios traen duración + 35 muestras) y las cortadas al guardar
(`(cut at the save)`). **Cuatro midrolls más el 30 en esportmaniacos**
(1080p60, 1.0.3), que es el canal del desastre del 16: 62, 96, 59 y 130 s, los cuatro intercambiados a 1080p60 con
**0 `offQuality`, 0 reinicios, 0 UI de anuncio y 0 merges o blancos**. Tres llevaron `held` y solo uno se notó, y eso
es lo que los separa: con un `held` suelto (1,6 s en el de pod=3, 1,45 s en el de 130 s) el espectador no vio nada,
mientras que en el de pod=2 los **cinco tokens web se contaminaron en la misma ronda**
(`site`/`popout`/`frontpage`/`mobile_web` a la vez, solo `embed` limpio un poll más) y, aunque dos `held` de 0,9 s y
1,8 s cubrieron los 2,2 s hasta que `site` volvió limpio y el player **nunca vio `autoplay` 360p**, el propio player
de Twitch se puso **en pausa 4,0 s** (`playerState` Buffering 15:25:32 → Playing 15:25:36, `t` clavado en 3460, los
fotogramas quietos, el elemento siempre a 1920 px): no lo hizo nuestro código (`restarts` vacío) y el guardián no
actúa sobre un vídeo en pausa. **`npm run records` no lo cuenta como parón** — `clockStill` y `pictureStill` salen 0
porque estaba en pausa, y lo que lo delata es el campo `paused=4` de las muestras. Cuatro segundos congelado a
1080p60 es lo que cuesta no bajar a 360p, que es el revés del lote del 23; por debajo de los 6 s del guardián y sin
tocar nada. **El de 130 s es además el más largo del día y el más limpio**: el anuncio cosido solo duró 51 s y el
resto es la cola `MARKED_LIVE` del anuncio client-side, que se corta por red (26 peticiones a `edge.ads.twitch.tv`
en la sesión), con 155 muestras seguidas a 1920 px y 60 fps sin pausa ni parón. **Treinta y un cortes más del 1 al 4 de
noviembre** (reventxz ×10, elbokeron 1, pausenpaii 2 y esportmaniacos ×18, todos a 1080p60 con la 1.0.4 y la 1.0.5): 0
`offQuality`, 0 reinicios, 0 UI de anuncio y 0 merges o blancos; doce de los de esportmaniacos con `held` de 1-1,8 s y
ninguno le costó nada al espectador: la única muestra en pausa de los 31 es un buffering de 0,6 s al arrancar el de las
15:32Z del día 2 (los cinco backups un número atrás en la primera ronda), 24 s antes de su `held`. Desde el 1 de noviembre
todos los registros los dispara un `held` de esportmaniacos; los demás canales no dejan ninguno. **Del 19 al 21 de
noviembre, 42 midrolls con la 1.0.7 (teshrak, toadamarillo, esportmaniacos, caedrel, anngirv) con el formato nuevo de
Twitch:** 0 `offQuality`, 0 UI de anuncio, 0 parones, pero 16 con reinicio del worker en el primer poll (`t` a 0 en las
muestras, `sequenceRestart` de 6 a 25 números) y, en todos, la vuelta a la página 26-52 s por detrás de lo entregado
(invisible para las muestras: el reloj sigue; en el de las 15:31Z del 20 el player de Twitch soltó un
`PlayerRecoverableError Segment`, 2 s en pausa y un salto de +23 s). Fran lo describió el 21 como "mucho desync del
directo de vez en cuando". Es lo que arregla la 1.0.8, vista en su pestaña el 27 de noviembre ya con la 1.0.11: once midrolls de teshrak y tres de
esportmaniacos, todos `swapped` a 1080p60, `pageRebased live` de −1 a −3 al final, 0 reinicios y 0 parones. **Del 4 al 5
de diciembre, 34 midrolls con la 1.0.12 (teshrak, esportmaniacos, toadamarillo, nissaxter, reventxz) y el cuadro es otro:**
en 32 los seis tipos volvieron `ads` de la primera ronda a la última, `autoplay` incluido, y el corte salió `swapped=0
merged=N blanked=N` con el player en `Buffering` 80-150 s (pods de 4 a 7 anuncios, cada 15 min en los canales con
horario); al acabar, otros 7-17 s parado hasta el pause/play del guardián, o un `sequenceRestart` cuando un respaldo
volvía limpio en la cola (esportmaniacos, nueve de once). Fran lo describió el 5 como "se me cortan bastante los directos"
y dudaba de su conexión: fuera de los cortes, en 4,3 h de muestras, ni un segundo parado. El tramo del pod es de Twitch y
no tiene arreglo conocido; el de después era nuestro y es lo que cambia la 1.0.13. **Primera pasada en vivo con ella, el 5
(`verify --breaks=2`, reventxz 12:03Z, sin sesión, 720p60, pod=2, 43 s):** los siete tipos `ads`, también
`picture-by-picture(page)`; 12-14 s congelado (el pod de esa sesión eran 10 segmentos y el directo se lista debajo en
cuanto está), `pageTail` a los 12 s, `pageKept` 5 al final, y 90 s seguidos reproduciendo después sin parón ni reinicio.
**`verify` daba ese corte por `BLOCKED` con "longest clock stall 0 s"** porque no contaba el buffering en pausa del propio
player: desde el 5 imprime también lo que el vídeo estuvo sin avanzar del todo y el veredicto dice `AD NOT SHOWN, BUT THE
PICTURE FROZE N s`. En `npm run records`, lo mismo se lee en `paused=N` y `ready<3=N`, no en `clockStill`. **Esa misma
tarde, con la grabación del directo (ver "Decisiones"), tres midrolls reales más en reventxz (sin sesión, 720p60):** 14:03Z
(pod=2, 48 s) con la primera versión, 5 de 5 polls desde la grabación y 6,5 s + 6 s de buffering en la entrada; 14:18Z
(pod=1, 46 s) y 14:33Z (pod=1, 39 s) con la discontinuidad: 4 de 4, **0 s sin avanzar**, ninguna muestra en pausa, la misma
anchura todo el corte, buffer de 0,7 a 9,6 s al entrar y entre 3,6 y 12,6 s después, `vodExit corrected 0`, `=> BLOCKED`. Y
diez cortes falsos (`test/twitch-recording.mjs`): reventxz (TS), teshrak (fMP4, automática y fijada), caedrel (segmentos
irregulares) e ibai (4,17 s) con 0 s parado en la forma final. **Falta verlo con la cuenta de Fran, a 1080p60 y en un pod
largo** (los suyos son de 4 a 7 anuncios; los de esas pasadas, de 1 y 2): `pendientes`. Cada corte servido por la grabación
deja registro (`recording N` en `breakFlaws`) hasta que se haya visto bastante.

**Al limpiar navegadores de prueba colgados, nunca `taskkill //IM chrome.exe`:** mata el Chrome de
Fran (memoria `no-matar-chrome-por-nombre-de-imagen` en `Projects`).

## Memoria del proyecto

Las memorias de este repo viven en `.claude/memory/` — un hecho por fichero, más `MEMORY.md` de
índice — y se commitean con él. **Escribe, actualiza y lee ahí; nunca en `~/.claude`**: así
viajan con el repo a cualquier máquina y las hereda cualquier agente que lo clone.

Si lo que surge es específico de **otro** proyecto, su memoria va al `.claude/memory/` de aquel,
no a este: la memoria se guarda donde vive su tema, no donde se ejecuta la sesión.

@.claude/memory/MEMORY.md
