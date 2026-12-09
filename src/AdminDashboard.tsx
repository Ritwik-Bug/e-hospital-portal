import { FormEvent, useEffect, useState } from "react";
import {
  apiFetch,
  AdminAppointment,
  AdminOverview,
  AdminQueueEntry,
  Notification,
  Patient,
} from "./api";
import {
  Activity,
  CalendarDays,
  Check,
  ClipboardList,
  FilePlus2,
  HeartPulse,
  LogOut,
  Mail,
  Users,
} from "lucide-react";

type Props = {
  currentUser: Patient;
  token: string;
  onLogout: () => void;
};

type Tab = "overview" | "appointments" | "queue" | "records" | "notifications";

function AdminDashboard({ currentUser, token, onLogout }: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
  const [queue, setQueue] = useState<AdminQueueEntry[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [overviewResponse, appointmentResponse, queueResponse, notificationResponse] =
          await Promise.all([
            apiFetch<{ patients: number; appointments: number; activeQueue: number; records: number; recentAudit: AdminOverview["recentAudit"] }>(
              "/admin/overview",
              {},
              token,
            ),
            apiFetch<{ appointments: AdminAppointment[] }>("/admin/appointments", {}, token),
            apiFetch<{ entries: AdminQueueEntry[] }>("/admin/queue", {}, token),
            apiFetch<{ notifications: Notification[] }>("/notifications", {}, token),
          ]);
        if (active) {
          setOverview(overviewResponse);
          setAppointments(appointmentResponse.appointments);
          setQueue(queueResponse.entries);
          setNotifications(notificationResponse.notifications);
        }
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Unable to load dashboard.");
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [token]);

  const updateAppointment = async (id: number, status: string) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/appointments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }, token);
      setAppointments((items) =>
        items.map((item) => item.id === id ? { ...item, status } : item),
      );
      setNotice(`Appointment marked ${status}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update appointment.");
    } finally {
      setBusy(false);
    }
  };

  const updateQueue = async (id: number, status: string, waitMinutes: number) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/queue/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, waitMinutes }),
      }, token);
      setQueue((items) =>
        items.map((item) => item.id === id ? { ...item, status, waitMinutes } : item),
      );
      setNotice("Queue entry updated.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update queue.");
    } finally {
      setBusy(false);
    }
  };

  const createRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiFetch("/admin/medical-records", {
        method: "POST",
        body: JSON.stringify({
          patientEmail: formData.get("patientEmail"),
          title: formData.get("title"),
          recordType: formData.get("recordType"),
          recordDate: formData.get("recordDate"),
          doctor: formData.get("doctor"),
          summary: formData.get("summary"),
        }),
      }, token);
      setNotice("Medical record created.");
      form.reset();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to create record.");
    } finally {
      setBusy(false);
    }
  };

  const navItems: Array<{ id: Tab; label: string; icon: typeof Activity }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "appointments", label: "Appointments", icon: CalendarDays },
    { id: "queue", label: "Queue", icon: ClipboardList },
    { id: "records", label: "Medical records", icon: FilePlus2 },
    { id: "notifications", label: "Notifications", icon: Mail },
  ];

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand"><HeartPulse /> E-Hospital</div>
        <nav>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button className={tab === id ? "active" : ""} onClick={() => setTab(id)} key={id}>
              <Icon /> {label}
            </button>
          ))}
        </nav>
        <div className="admin-user">
          <span>{currentUser.fullName.slice(0, 1)}</span>
          <div><strong>{currentUser.fullName}</strong><small>{currentUser.role}</small></div>
          <button onClick={onLogout} aria-label="Log out"><LogOut /></button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-header">
          <div>
            <small>HOSPITAL MANAGEMENT</small>
            <h1>{navItems.find((item) => item.id === tab)?.label}</h1>
          </div>
          <span className="admin-live"><i /> Live system</span>
        </header>

        {tab === "overview" && overview && (
          <>
            <div className="stat-grid">
              <article><span><Users /></span><div><small>Patients</small><strong>{overview.patients}</strong></div></article>
              <article><span><CalendarDays /></span><div><small>Appointments</small><strong>{overview.appointments}</strong></div></article>
              <article><span><ClipboardList /></span><div><small>Active queue</small><strong>{overview.activeQueue}</strong></div></article>
              <article><span><FilePlus2 /></span><div><small>Medical records</small><strong>{overview.records}</strong></div></article>
            </div>
            <section className="admin-panel">
              <h2>Recent system activity</h2>
              <div className="audit-list">
                {overview.recentAudit.map((item) => (
                  <div key={item.id}>
                    <span><Check /></span>
                    <div><strong>{item.action.replaceAll("-", " ")}</strong><small>{item.details || item.entityType || "System action"}</small></div>
                    <time>{new Date(item.createdAt).toLocaleString("en-IN")}</time>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === "appointments" && (
          <section className="admin-panel">
            <h2>Appointment requests</h2>
            <div className="admin-table">
              <div className="table-row table-head"><span>Patient</span><span>Department</span><span>Date</span><span>Status</span><span>Actions</span></div>
              {appointments.map((item) => (
                <div className="table-row" key={item.id}>
                  <span><strong>{item.patientName}</strong><small>{item.patientEmail}</small></span>
                  <span>{item.department}</span>
                  <span>{new Date(`${item.appointmentDate}T00:00:00`).toLocaleDateString("en-IN")}</span>
                  <span className={`status-pill ${item.status}`}>{item.status}</span>
                  <span className="table-actions">
                    <button disabled={busy} onClick={() => updateAppointment(item.id, "confirmed")}>Confirm</button>
                    <button disabled={busy} onClick={() => updateAppointment(item.id, "completed")}>Complete</button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === "queue" && (
          <section className="admin-panel">
            <h2>Patient queue control</h2>
            <div className="queue-admin-grid">
              {queue.map((item) => (
                <article key={item.id}>
                  <span className="queue-token">{item.token}</span>
                  <div><strong>{item.patientName}</strong><small>{item.department}</small></div>
                  <label>Wait (min)<input type="number" min="0" value={item.waitMinutes} onChange={(event) =>
                    setQueue((items) => items.map((entry) => entry.id === item.id
                      ? { ...entry, waitMinutes: Number(event.target.value) }
                      : entry))
                  } /></label>
                  <select value={item.status} onChange={(event) =>
                    setQueue((items) => items.map((entry) => entry.id === item.id
                      ? { ...entry, status: event.target.value }
                      : entry))
                  }>
                    <option>Waiting</option><option>Next</option><option>Now</option><option>Completed</option>
                  </select>
                  <button disabled={busy} onClick={() => updateQueue(item.id, item.status, item.waitMinutes)}>Save</button>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "records" && (
          <section className="admin-panel record-form-panel">
            <h2>Create medical record</h2>
            <form onSubmit={createRecord}>
              <label>Patient email<input name="patientEmail" type="email" required /></label>
              <label>Record title<input name="title" required /></label>
              <label>Record type<select name="recordType"><option>report</option><option>prescription</option><option>visit-summary</option></select></label>
              <label>Record date<input name="recordDate" type="date" required /></label>
              <label>Doctor<input name="doctor" required /></label>
              <label className="wide">Summary<textarea name="summary" rows={4} /></label>
              <button className="primary-button" disabled={busy}>Create record</button>
            </form>
          </section>
        )}

        {tab === "notifications" && (
          <section className="admin-panel">
            <h2>Notification outbox</h2>
            <div className="notification-list">
              {notifications.map((item) => (
                <article key={item.id}>
                  <span><Mail /></span>
                  <div><strong>{item.subject}</strong><p>{item.message}</p><small>{item.channel} • {item.status}</small></div>
                  <time>{new Date(item.createdAt).toLocaleString("en-IN")}</time>
                </article>
              ))}
              {notifications.length === 0 && <p>No notifications yet.</p>}
            </div>
          </section>
        )}

        {notice && <div className="admin-toast"><Check /> {notice}</div>}
      </main>
    </div>
  );
}

export default AdminDashboard;
