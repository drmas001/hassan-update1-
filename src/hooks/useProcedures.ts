import { useState, useEffect } from 'react';
import { db } from '../lib/db';
import { getCurrentUser } from '../lib/auth';
import toast from 'react-hot-toast';
import type { Database } from '../types/database';

type Procedure = Database['public']['Tables']['procedures']['Row'] & {
  performer: {
    name: string;
  };
};

export function useProcedures(patientId: string) {
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function fetchProcedures() {
      try {
        setLoading(true);
        const { data, error } = await db
          .from('procedures')
          .select(`
            *,
            performer:users!procedures_performer_id_fkey(name)
          `)
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false });

        if (error) throw error;
        if (mounted) {
          setProcedures(data || []);
        }
      } catch (error) {
        console.error('Error fetching procedures:', error);
        toast.error('Failed to load procedures');
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    fetchProcedures();

    // Subscribe to real-time changes
    const channel = db
      .channel(`procedures_${patientId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'procedures',
          filter: `patient_id=eq.${patientId}`
        },
        async (payload) => {
          if (!mounted) return;

          if (payload.eventType === 'INSERT') {
            // Fetch the complete procedure with performer details
            const { data } = await db
              .from('procedures')
              .select(`
                *,
                performer:users!procedures_performer_id_fkey(name)
              `)
              .eq('id', payload.new.id)
              .single();

            if (data) {
              setProcedures(current => [data, ...current]);

              // Create notification
              const user = getCurrentUser();
              if (user) {
                const newProcedure = payload.new as Procedure;
                
                await db.from('notifications').insert([
                  {
                    type: 'status',
                    message: `New procedure recorded: ${newProcedure.name}`,
                    severity: newProcedure.outcome === 'Unsuccessful' ? 'warning' : 'info',
                    user_id: user.id,
                    patient_id: patientId,
                  },
                ]);
              }

              toast.success('New procedure recorded');
            }
          }
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      db.removeChannel(channel);
    };
  }, [patientId]);

  return { procedures, loading };
}