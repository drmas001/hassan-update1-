import { useState, useEffect } from 'react';
import { db } from '../lib/db';
import { getCurrentUser } from '../lib/auth';
import toast from 'react-hot-toast';

export interface Notification {
  id: string;
  type: 'status' | 'lab' | 'medication' | 'discharge';
  message: string;
  severity: 'info' | 'warning' | 'critical';
  created_at: string;
  read: boolean;
}

export function useNotifications() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const user = getCurrentUser();
        if (!user) return;


        const { data, error } = await db
          .from('notifications')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(10);

        if (error) throw error;
        setNotifications((data || []) as Notification[]);
      } catch (error) {
        console.error('Error fetching notifications:', error);
        toast.error('Failed to load notifications');
      } finally {
        setLoading(false);
      }
    };

    fetchNotifications();

    // Subscribe to real-time notifications
    const user = getCurrentUser();
    if (!user) return;

    
    const channel = db
      .channel('notifications')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setNotifications((current) => [payload.new as Notification, ...current]);
            
            // Show toast for new notifications
            const notification = payload.new as Notification;
            switch (notification.severity) {
              case 'critical':
                toast.error(notification.message);
                break;
              case 'warning':
                toast(notification.message, { icon: '⚠️' });
                break;
              default:
                toast.success(notification.message);
            }
          }
        }
      )
      .subscribe();

    return () => {
      db.removeChannel(channel);
    };
  }, []);

  const markAsRead = async (notificationId: string) => {
    try {
      const { error } = await db
        .from('notifications')
        .update({ read: true })
        .eq('id', notificationId);

      if (error) throw error;

      setNotifications((current) =>
        current.map((n) =>
          n.id === notificationId ? { ...n, read: true } : n
        )
      );
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  return { notifications, loading, markAsRead };
}