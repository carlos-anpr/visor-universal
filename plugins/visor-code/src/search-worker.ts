import { findMatches, type SearchRequest } from './search-engine.ts';
const worker = self as unknown as {
  onmessage: (event: MessageEvent<SearchRequest>) => void;
  postMessage(data: unknown): void;
};
worker.onmessage = event => worker.postMessage(findMatches(event.data));
