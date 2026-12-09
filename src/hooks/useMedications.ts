import { useState, useEffect } from 'react';
import { db, refreshNow } from '../lib/db';
import { getCurrentUser } from '../lib/auth';
import type { Database } from '../types/database';
import toast from 'react-hot-toast';

type Medication = Database['public']['Tables']['medications']['Row'] & {
  prescriber?: {
    name: string;
  };
};

export function useMedications(patientId: string) {
  const [medications, setMedications] = useState<Medication[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function fetchMedications() {
      try {
        setLoading(true);
        const { data, error } = await db
          .from('medications')
          .select(`
            *,
            prescriber:users!medications_prescribed_by_fkey(name)
          `)
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false });

        if (error) throw error;
        if (mounted) {
          setMedications(data || []);
        }
      } catch (error) {
        console.error('Error fetching medications:', error);
        toast.error('Failed to load medications');
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    fetchMedications();

    // Subscribe to real-time changes
    const channel = db
      .channel(`medications_${patientId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'medications',
          filter: `patient_id=eq.${patientId}`
        },
        async (payload) => {
          if (!mounted) return;

          if (payload.eventType === 'INSERT') {
            // Fetch the complete medication record with prescriber details
            const { data } = await db
              .from('medications')
              .select(`
                *,
                prescriber:users!medications_prescribed_by_fkey(name)
              `)
              .eq('id', payload.new.id)
              .single();

            if (data) {
              setMedications(current => [data, ...current]);
              toast.success('New medication added');
            }
          } else if (payload.eventType === 'UPDATE') {
            // Fetch updated medication to get prescriber details
            const { data } = await db
              .from('medications')
              .select(`
                *,
                prescriber:users!medications_prescribed_by_fkey(name)
              `)
              .eq('id', payload.new.id)
              .single();

            if (data) {
              setMedications(current =>
                current.map(med =>
                  med.id === payload.new.id ? data : med
                )
              );
              
              if (payload.new.status === 'Discontinued') {
                toast.success('Medication discontinued');
              } else if (payload.new.status === 'Completed') {
                toast.success('Medication marked as completed');
              } else {
                toast.success('Medication updated');
              }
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

  const updateMedicationStatus = async (medicationId: string, newStatus: Medication['status']) => {
    try {
      const { error } = await db
        .from('medications')
        .update({
          status: newStatus,
          end_date: newStatus !== 'Active' ? new Date().toISOString() : null,
        })
        .eq('id', medicationId);

      if (error) throw error;
      refreshNow();

      // Create notification
      const user = getCurrentUser();
      if (!user) return;

      const medication = medications.find(m => m.id === medicationId);
      if (medication) {
        await db.from('notifications').insert([
          {
            type: 'medication',
            message: `Medication ${medication.name} ${newStatus.toLowerCase()}`,
            severity: 'info',
            user_id: user.id,
            patient_id: patientId,
          },
        ]);
      }
    } catch (error) {
      console.error('Error updating medication:', error);
      toast.error('Failed to update medication');
      throw error;
    }
  };

  return {
    medications,
    loading,
    updateMedicationStatus,
  };
}