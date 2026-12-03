import { isIOS } from './ios.ts';

/** Covers iPadOS desktop user agents as well as Android phones/tablets. Not a memory benchmark. */
export const isMobileStudio = (): boolean => typeof navigator !== 'undefined' && (
  isIOS() || /android|mobile/i.test(navigator.userAgent)
);
export const MOBILE_LYRICS_NOTICE = 'A transcrição automática da letra está desativada em celulares e tablets, incluindo iPhone e iPad. O sistema pode interromper tarefas que usam muita memória. Neste aparelho, a letra é buscada no LRCLIB quando a música é analisada; para transcrever com Whisper, abra esta música em um computador. Você ainda pode inserir ou editar a letra manualmente.';
export const MOBILE_TRACKS_NOTICE = 'Celular e tablet: a separação pode não funcionar neste aparelho, porque depende da memória e do navegador. Você pode tentar: o app usa a placa de vídeo quando o navegador libera (WebGPU) e, se não, o processador, bem mais devagar. As faixas ficam só nesta sessão. No computador a separação é mais rápida e completa.';
/** Shown wherever a feature runs with reduced models on phones and tablets. */
export const MOBILE_MODELS_NOTICE = 'No celular, os modelos são reduzidos para caber na memória do aparelho. Para melhor desempenho e resultados completos, use um computador.';

export const MOBILE_LITE_WARNING = 'No celular pode levar de alguns minutos a mais de uma hora por música e usar muita memória. Se o app fechar ou recarregar, este aparelho não aguentou: tente as 4 faixas, feche outros apps ou use o computador. Mantenha a tela aberta e o aparelho na tomada.';
