import { useState, useEffect } from 'react';
import { db } from '../lib/db';
import toast from 'react-hot-toast';
import { withStatus } from '../lib/patientStatus';
import type { Patient as PatientRecord } from '../types/patient';

type Patient = PatientRecord & { attending_physician?: { name: string; employee_code: string } | null };

export function usePatient(patientId: string) {
  const [patient, setPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let mounted = true;

    async function fetchPatient() {
      try {
        setLoading(true);
        setError(null);

        const { data, error: queryError } = await db
          .from('patients')
          .select(`
            *,
            attending_physician:users!patients_attending_physician_id_fkey(
              name,
              employee_code
            )
          `)
          .eq('id', patientId)
          .single();

        if (queryError) throw queryError;
        if (!data) throw new Error('Patient not found');

        if (mounted) {
          setPatient(withStatus(data) as Patient);
        }
      } catch (err) {
        console.error('Error fetching patient:', err);
        if (mounted) {
          setError(err instanceof Error ? err : new Error('Failed to fetch patient'));
          toast.error('Failed to load patient data');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    if (patientId) {
      fetchPatient();

      // Subscribe to real-time changes
      const channel = db
        .channel(`patient_${patientId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'patients',
            filter: `id=eq.${patientId}`
          },
          async (payload) => {
            if (!mounted) return;

            if (payload.eventType === 'UPDATE') {
              const { data } = await db
                .from('patients')
                .select(`
                  *,
                  attending_physician:users!patients_attending_physician_id_fkey(
                    name,
                    employee_code
                  )
                `)
                .eq('id', patientId)
                .single();

              if (data) {
                setPatient(withStatus(data) as Patient);
              }
            }
          }
        )
        .subscribe();

      return () => {
        mounted = false;
        db.removeChannel(channel);
      };
    }
  }, [patientId]);

  return { patient, loading, error };
}