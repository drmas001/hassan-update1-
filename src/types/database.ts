// Generated from db/migrations by db/tests/gentypes.mjs — do not edit by hand.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      admission_episodes: {
        Row: {
          id: string;
          patient_id: string;
          admission_date: string;
          discharge_date: string | null;
          primary_diagnosis: string;
          attending_physician_id: string;
          bed_number: string;
          status: string;
          readmission_reason: string | null;
          is_readmission: boolean;
          previous_episode_id: string | null;
          history: string;
          examination: string;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          admission_date?: string;
          discharge_date?: string | null;
          primary_diagnosis?: string;
          attending_physician_id: string;
          bed_number: string;
          status?: string;
          readmission_reason?: string | null;
          is_readmission?: boolean;
          previous_episode_id?: string | null;
          history?: string;
          examination?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          admission_date?: string;
          discharge_date?: string | null;
          primary_diagnosis?: string;
          attending_physician_id?: string;
          bed_number?: string;
          status?: string;
          readmission_reason?: string | null;
          is_readmission?: boolean;
          previous_episode_id?: string | null;
          history?: string;
          examination?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'admission_episodes_attending_physician_id_fkey';
            columns: ['attending_physician_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'admission_episodes_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: true;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'admission_episodes_previous_episode_id_fkey';
            columns: ['previous_episode_id'];
            isOneToOne: false;
            referencedRelation: 'admission_episodes';
            referencedColumns: ['id'];
          },
        ];
      };
      audit_log: {
        Row: {
          id: number;
          occurred_at: string;
          actor_id: string | null;
          table_name: string;
          row_id: string | null;
          action: string;
          old_data: Json | null;
          new_data: Json | null;
        };
        Insert: {
          id?: number;
          occurred_at?: string;
          actor_id?: string | null;
          table_name: string;
          row_id?: string | null;
          action: string;
          old_data?: Json | null;
          new_data?: Json | null;
        };
        Update: {
          id?: number;
          occurred_at?: string;
          actor_id?: string | null;
          table_name?: string;
          row_id?: string | null;
          action?: string;
          old_data?: Json | null;
          new_data?: Json | null;
        };
        Relationships: [

        ];
      };
      daily_notes: {
        Row: {
          id: string;
          patient_id: string;
          note_date: string;
          subjective: string;
          objective: string;
          assessment: string;
          plan: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          note_date?: string;
          subjective: string;
          objective: string;
          assessment: string;
          plan: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          note_date?: string;
          subjective?: string;
          objective?: string;
          assessment?: string;
          plan?: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'daily_notes_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'daily_notes_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
        ];
      };
      discharges: {
        Row: {
          id: string;
          patient_id: string;
          episode_id: string | null;
          discharge_date: string;
          discharge_diagnosis: string;
          discharge_summary: string;
          discharge_medications: string | null;
          follow_up_instructions: string | null;
          discharge_condition: string;
          discharged_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          episode_id?: string | null;
          discharge_date: string;
          discharge_diagnosis: string;
          discharge_summary: string;
          discharge_medications?: string | null;
          follow_up_instructions?: string | null;
          discharge_condition: string;
          discharged_by?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          episode_id?: string | null;
          discharge_date?: string;
          discharge_diagnosis?: string;
          discharge_summary?: string;
          discharge_medications?: string | null;
          follow_up_instructions?: string | null;
          discharge_condition?: string;
          discharged_by?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'discharges_discharged_by_fkey';
            columns: ['discharged_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'discharges_episode_id_fkey';
            columns: ['episode_id'];
            isOneToOne: false;
            referencedRelation: 'admission_episodes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'discharges_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
        ];
      };
      lab_reference_ranges: {
        Row: {
          id: string;
          test_type: string;
          min_value: number | null;
          max_value: number | null;
          unit: string | null;
          description: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          test_type: string;
          min_value?: number | null;
          max_value?: number | null;
          unit?: string | null;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          test_type?: string;
          min_value?: number | null;
          max_value?: number | null;
          unit?: string | null;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [

        ];
      };
      lab_results: {
        Row: {
          id: string;
          patient_id: string;
          category: string;
          test_type: string;
          test_name: string;
          result: string;
          unit: string | null;
          reference_range: string | null;
          status: string;
          previous_result: string | null;
          delta: number | null;
          ordered_by: string;
          resulted_at: string;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          category?: string;
          test_type?: string;
          test_name: string;
          result: string;
          unit?: string | null;
          reference_range?: string | null;
          status: string;
          previous_result?: string | null;
          delta?: number | null;
          ordered_by?: string;
          resulted_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          category?: string;
          test_type?: string;
          test_name?: string;
          result?: string;
          unit?: string | null;
          reference_range?: string | null;
          status?: string;
          previous_result?: string | null;
          delta?: number | null;
          ordered_by?: string;
          resulted_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'lab_results_ordered_by_fkey';
            columns: ['ordered_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'lab_results_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
        ];
      };
      medications: {
        Row: {
          id: string;
          patient_id: string;
          name: string;
          dosage: string;
          route: string;
          frequency: string;
          start_date: string;
          end_date: string | null;
          status: string;
          prescribed_by: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          name: string;
          dosage: string;
          route: string;
          frequency: string;
          start_date?: string;
          end_date?: string | null;
          status?: string;
          prescribed_by?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          name?: string;
          dosage?: string;
          route?: string;
          frequency?: string;
          start_date?: string;
          end_date?: string | null;
          status?: string;
          prescribed_by?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'medications_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'medications_prescribed_by_fkey';
            columns: ['prescribed_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          type: string;
          message: string;
          severity: string;
          user_id: string;
          patient_id: string | null;
          read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          type: string;
          message: string;
          severity: string;
          user_id?: string;
          patient_id?: string | null;
          read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          type?: string;
          message?: string;
          severity?: string;
          user_id?: string;
          patient_id?: string | null;
          read?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      patients: {
        Row: {
          id: string;
          mrn: string;
          name: string;
          age: number;
          gender: string;
          diagnosis: string;
          bed_number: string;
          admission_date: string;
          history: string;
          examination: string;
          notes: string | null;
          attending_physician_id: string | null;
          condition: string;
          discharge_status: string;
          discharge_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          mrn: string;
          name: string;
          age: number;
          gender: string;
          diagnosis: string;
          bed_number: string;
          admission_date?: string;
          history: string;
          examination: string;
          notes?: string | null;
          attending_physician_id?: string | null;
          condition?: string;
          discharge_status?: string;
          discharge_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          mrn?: string;
          name?: string;
          age?: number;
          gender?: string;
          diagnosis?: string;
          bed_number?: string;
          admission_date?: string;
          history?: string;
          examination?: string;
          notes?: string | null;
          attending_physician_id?: string | null;
          condition?: string;
          discharge_status?: string;
          discharge_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'patients_attending_physician_id_fkey';
            columns: ['attending_physician_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      procedures: {
        Row: {
          id: string;
          patient_id: string;
          performer_id: string;
          name: string;
          category: string;
          description: string;
          complications: string | null;
          outcome: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          performer_id?: string;
          name: string;
          category: string;
          description: string;
          complications?: string | null;
          outcome: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          performer_id?: string;
          name?: string;
          category?: string;
          description?: string;
          complications?: string | null;
          outcome?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'procedures_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'procedures_performer_id_fkey';
            columns: ['performer_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      progress_notes: {
        Row: {
          id: string;
          patient_id: string;
          content: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          content: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          content?: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'progress_notes_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'progress_notes_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
        ];
      };
      users: {
        Row: {
          id: string;
          employee_code: string;
          name: string;
          role: string;
          is_active: boolean;
          must_change_password: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          employee_code: string;
          name: string;
          role: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          employee_code?: string;
          name?: string;
          role?: string;
          is_active?: boolean;
          must_change_password?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [

        ];
      };
      vitals: {
        Row: {
          id: string;
          patient_id: string;
          heart_rate: number | null;
          blood_pressure: string | null;
          temperature: number | null;
          oxygen_saturation: number | null;
          respiratory_rate: number | null;
          recorded_by: string;
          recorded_at: string;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          heart_rate?: number | null;
          blood_pressure?: string | null;
          temperature?: number | null;
          oxygen_saturation?: number | null;
          respiratory_rate?: number | null;
          recorded_by?: string;
          recorded_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          patient_id?: string;
          heart_rate?: number | null;
          blood_pressure?: string | null;
          temperature?: number | null;
          oxygen_saturation?: number | null;
          respiratory_rate?: number | null;
          recorded_by?: string;
          recorded_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'vitals_patient_id_fkey';
            columns: ['patient_id'];
            isOneToOne: false;
            referencedRelation: 'patients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'vitals_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      admit_patient: {
        Args: {
          p_mrn: string; p_name: string; p_age: number; p_gender: string; p_diagnosis: string;
          p_bed_number: string; p_history: string; p_examination: string;
          p_notes?: string | null; p_readmission_reason?: string | null; p_attending_physician_id?: string | null;
        };
        Returns: Database['public']['Tables']['patients']['Row'];
      };
      discharge_patient: {
        Args: {
          p_patient_id: string; p_discharge_date: string; p_discharge_diagnosis: string; p_discharge_summary: string;
          p_discharge_medications?: string | null; p_follow_up_instructions?: string | null; p_discharge_condition?: string;
        };
        Returns: Database['public']['Tables']['discharges']['Row'];
      };
      bootstrap_admin: {
        Args: { p_setup_code: string; p_employee_code: string; p_name: string };
        Returns: Database['public']['Tables']['users']['Row'];
      };
      password_changed: { Args: Record<string, never>; Returns: undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
}

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
