import { useQuery as useBaseQuery } from '@tanstack/react-query';
import { useHydrated } from '@/lib/i18n/usePathname';

const PENDING = {
  data: undefined, error: null, status: 'pending', fetchStatus: 'fetching',
  isPending: true, isLoading: true, isFetching: true, isSuccess: false, isError: false,
};

/** TanStack's useQuery, but pending while hydrating: the restored cache can be ready before a late
 *  Suspense boundary hydrates, and rendering it over the shell's skeleton is a hydration mismatch. */
export const useQuery = ((options: Parameters<typeof useBaseQuery>[0]) => {
  const q = useBaseQuery(options);
  return useHydrated() ? q : PENDING;
}) as typeof useBaseQuery;
