import { useAuth } from '../lib/auth';

// Signed-in staff member (null while signed out or still loading).
export function useUser() {
  return useAuth().user;
}
