import type { PatientCondition, DischargeStatus } from '../types/patient';

// One display status per patient, derived from the two stored columns:
// a discharged patient is "Discharged"; otherwise their clinical condition.
export type PatientStatus = PatientCondition | 'Discharged';

interface StatusColumns {
  condition: string;
  discharge_status: string;
}

export function patientStatus(patient: StatusColumns): PatientStatus {
  return patient.discharge_status === 'Discharged' ? 'Discharged' : (patient.condition as PatientCondition);
}

export function withStatus<T extends StatusColumns>(patient: T): T & {
  status: PatientStatus;
  condition: PatientCondition;
  discharge_status: DischargeStatus;
} {
  return {
    ...patient,
    condition: patient.condition as PatientCondition,
    discharge_status: patient.discharge_status as DischargeStatus,
    status: patientStatus(patient),
  };
}

const PILL_STYLES: Record<PatientStatus, string> = {
  Active: 'bg-green-100 text-green-800',
  Critical: 'bg-red-100 text-red-800',
  DNR: 'bg-purple-100 text-purple-800',
  Discharged: 'bg-gray-100 text-gray-700',
};

export function statusPillClass(status: PatientStatus): string {
  return `inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${PILL_STYLES[status]}`;
}
