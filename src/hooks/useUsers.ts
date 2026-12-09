import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { StaffUser } from '../lib/auth';
import toast from 'react-hot-toast';

export function useUsers() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchUsers = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setUsers((data as StaffUser[]) || []);
    } catch (error) {
      console.error('Error fetching users:', error);
      toast.error('Failed to load employees');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();

    const channel = supabase
      .channel('users_channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, () => {
        fetchUsers();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchUsers]);

  // Staff are deactivated, never deleted: their name must stay attached to
  // the vitals, orders and notes they recorded.
  async function deleteUser(userId: string) {
    try {
      const { data, error } = await supabase
        .from('users')
        .update({ is_active: false })
        .eq('id', userId)
        .select('id');

      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Not allowed');

      setUsers(current => current.filter(user => user.id !== userId));
      toast.success('Employee deactivated');
    } catch (error) {
      console.error('Error deactivating user:', error);
      toast.error('Failed to deactivate employee');
    }
  }

  return {
    users,
    loading,
    deleteUser,
    refreshUsers: fetchUsers,
  };
}
