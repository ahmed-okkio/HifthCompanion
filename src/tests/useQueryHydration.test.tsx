import { it, expect } from 'vitest';
import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useQuery } from '@/lib/query/useQuery';

function Name() {
  const q = useQuery({ queryKey: ['name'], queryFn: async () => 'fresh', staleTime: Infinity });
  return q.data ? <button>{q.data}</button> : <div>loading</div>;
}
const app = (qc: QueryClient) => <QueryClientProvider client={qc}><Name /></QueryClientProvider>;

it('a cache restored before hydration does not mismatch the prerendered skeleton', async () => {
  const el = document.createElement('div');
  el.innerHTML = renderToString(app(new QueryClient()));
  expect(el.textContent).toBe('loading');
  const qc = new QueryClient();
  qc.setQueryData(['name'], 'saved');
  const errors: unknown[] = [];
  await act(async () => { hydrateRoot(el, app(qc), { onRecoverableError: (e) => errors.push(e) }); });
  expect(errors).toEqual([]);
  expect(el.innerHTML).toBe('<button>saved</button>');
});
