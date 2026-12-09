import { FormEvent, useEffect, useState } from "react";
import {
  apiFetch,
  Appointment,
  MedicalRecord,
  Patient,
  QueueResponse,
} from "./api";
import AdminDashboard from "./AdminDashboard";
import PatientDashboard from "./PatientDashboard";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  HeartPulse,
  Hospital,
  LocateFixed,
  LockKeyhole,
  Mail,
  MapPin,
  Menu,
  Phone,
  ShieldCheck,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";

type AuthMode = "login" | "signup" | "forgot" | "reset";

const demoAccounts = [
  {
    role: "Patient",
    description: "Appointments, queue and medical records",
    email: "demo@ehospital.local",
    password: "demo123",
  },
  {
    role: "Doctor",
    description: "Schedules, visits and prescriptions",
    email: "doctor@ehospital.local",
    password: "doctor123",
  },
  {
    role: "Administrator / Staff",
    description: "Hospital management and operations",
    email: "admin@ehospital.local",
    password: "admin123",
  },
];

const services = [
  {
    icon: CalendarDays,
    title: "Easy appointments",
    text: "Choose a doctor and time that works for you. No phone calls needed.",
  },
  {
    icon: Activity,
    title: "Live queue status",
    text: "Track your position and estimated wait time from anywhere.",
  },
  {
    icon: ShieldCheck,
    title: "Secure medical records",
    text: "View prescriptions, reports and visit summaries in one safe place.",
  },
];

function App() {
  const [authOpen, setAuthOpen] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<number | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [token, setToken] = useState(() => localStorage.getItem("ehospital_token") || "");
  const [currentUser, setCurrentUser] = useState<Patient | null>(null);
  const [queueData, setQueueData] = useState<QueueResponse>({
    currentToken: "—",
    entries: [],
    updatedAt: "",
  });
  const [records, setRecords] = useState<MedicalRecord[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [resetToken, setResetToken] = useState("");

  useEffect(() => {
    document.body.style.overflow = authOpen || recordsOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [authOpen, recordsOpen]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verificationToken = params.get("verify");
    const passwordResetToken = params.get("reset");

    if (verificationToken) {
      apiFetch("/auth/verify", {
        method: "POST",
        body: JSON.stringify({ token: verificationToken }),
      }).then(() => {
        setNotice("Email verified. You can now use your account.");
        window.history.replaceState({}, "", window.location.pathname);
      }).catch((error) => {
        setNotice(error instanceof Error ? error.message : "Verification failed.");
      });
    }

    if (passwordResetToken) {
      setResetToken(passwordResetToken);
      setAuthMode("reset");
      setAuthOpen(true);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const loadPortalData = async () => {
      try {
        const queue = await apiFetch<QueueResponse>("/queue", {}, token);
        if (active) setQueueData(queue);

        if (token) {
          const [me, recordResponse, appointmentResponse] = await Promise.all([
            apiFetch<{ user: Patient }>("/auth/me", {}, token),
            apiFetch<{ records: MedicalRecord[] }>("/medical-records", {}, token),
            apiFetch<{ appointments: Appointment[] }>("/appointments", {}, token),
          ]);
          if (active) {
            setCurrentUser(me.user);
            setRecords(recordResponse.records);
            setAppointments(appointmentResponse.appointments);
          }
        } else if (active) {
          setCurrentUser(null);
          setRecords([]);
          setAppointments([]);
        }
      } catch (error) {
        if (active && token) {
          localStorage.removeItem("ehospital_token");
          setToken("");
          setNotice(error instanceof Error ? error.message : "Your session has expired.");
        }
      }
    };

    loadPortalData();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    const source = new EventSource(`/api/queue/stream${token ? `?token=${encodeURIComponent(token)}` : ""}`);
    source.onmessage = (event) => {
      try {
        setQueueData(JSON.parse(event.data) as QueueResponse);
      } catch {
        // Ignore malformed server events and keep the last valid queue snapshot.
      }
    };
    return () => source.close();
  }, [token]);

  const openAuth = (mode: AuthMode) => {
    setRecordsOpen(false);
    setAuthMode(mode);
    setAuthOpen(true);
  };

  const openRecords = () => {
    if (!token || !currentUser) {
      openAuth("login");
      return;
    }
    setSelectedRecordId(records[0]?.id ?? null);
    setRecordsOpen(true);
  };

  const handleBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    if (!token) {
      openAuth("login");
      setNotice("Please log in to book an appointment.");
      return;
    }

    try {
      await apiFetch<{ appointment: Appointment }>(
        "/appointments",
        {
          method: "POST",
          body: JSON.stringify({
            department: formData.get("department"),
            appointmentDate: formData.get("appointmentDate"),
          }),
        },
        token,
      );
      setNotice("Appointment request received! We’ll confirm your slot shortly.");
      form.reset();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Appointment request failed.");
    }
  };

  const handleAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const body = {
      email: formData.get("email"),
      password: formData.get("password"),
      ...(authMode === "signup" ? { fullName: formData.get("fullName") } : {}),
    };

    setAuthBusy(true);
    try {
      if (authMode === "forgot") {
        const result = await apiFetch<{ message: string; resetToken?: string }>(
          "/auth/forgot",
          { method: "POST", body: JSON.stringify({ email: body.email }) },
        );
        setNotice(result.resetToken
          ? `Local reset token: ${result.resetToken}`
          : result.message);
        setAuthOpen(false);
        return;
      }

      if (authMode === "reset") {
        const result = await apiFetch<{ message: string }>(
          "/auth/reset",
          {
            method: "POST",
            body: JSON.stringify({ token: resetToken, password: body.password }),
          },
        );
        setNotice(result.message);
        setAuthOpen(false);
        setAuthMode("login");
        return;
      }

      const result = await apiFetch<{ token: string; user: Patient; verificationToken?: string }>(
        authMode === "login" ? "/auth/login" : "/auth/register",
        { method: "POST", body: JSON.stringify(body) },
      );
      localStorage.setItem("ehospital_token", result.token);
      setToken(result.token);
      setCurrentUser(result.user);
      setAuthOpen(false);
      setNotice(
        authMode === "login"
          ? "Welcome back to E-Hospital."
          : result.verificationToken
            ? `Account created. Local verification token: ${result.verificationToken}`
            : "Your account has been created.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDemoLogin = async (email: string, password: string) => {
    setAuthBusy(true);
    try {
      const result = await apiFetch<{ token: string; user: Patient }>(
        "/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
      );
      localStorage.setItem("ehospital_token", result.token);
      setToken(result.token);
      setCurrentUser(result.user);
      setAuthOpen(false);
      setNotice(
        `Logged in as ${
          result.user.role === "patient"
            ? "Patient"
            : result.user.role === "doctor"
              ? "Doctor"
              : "Administrator / Staff"
        }.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Demo login failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem("ehospital_token");
    setToken("");
    setCurrentUser(null);
    setNotice("You have been logged out.");
  };

  const handleQueueCheck = async () => {
    if (!token) {
      openAuth("login");
      return;
    }
    try {
      await apiFetch(
        "/queue/join",
        {
          method: "POST",
          body: JSON.stringify({ department: "Cardiology" }),
        },
        token,
      );
      const queue = await apiFetch<QueueResponse>("/queue", {}, token);
      setQueueData(queue);
      setNotice("You have joined the Cardiology queue.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to check your queue.";
      if (message.includes("already")) {
        const queue = await apiFetch<QueueResponse>("/queue", {}, token);
        setQueueData(queue);
        setNotice("Your queue status is up to date.");
      } else {
        setNotice(message);
      }
    }
  };

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    setMenuOpen(false);
  };

  const nextAppointment = appointments[0];
  const appointmentDate = nextAppointment
    ? new Date(`${nextAppointment.appointmentDate}T00:00:00`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "No appointment";
  const userInitials = currentUser?.fullName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "RP";

  if (currentUser && currentUser.role !== "patient") {
    return <AdminDashboard currentUser={currentUser} token={token} onLogout={logout} />;
  }

  if (currentUser && currentUser.role === "patient") {
    return (
      <PatientDashboard
        currentUser={currentUser}
        token={token}
        onLogout={logout}
        initialNotice={notice}
      />
    );
  }

  return (
    <div className="app">
      <header className="header">
        <div className="container nav">
          <button className="brand" onClick={() => scrollTo("home")} aria-label="E-Hospital home">
            <span className="brand-mark"><HeartPulse size={25} /></span>
            <span>E-Hospital</span>
          </button>

          <nav className={`nav-links ${menuOpen ? "open" : ""}`}>
            <button onClick={() => scrollTo("home")}>Home</button>
            <button onClick={() => scrollTo("services")}>Services</button>
            <button onClick={() => scrollTo("queue")}>Patient Queue</button>
            <button onClick={() => scrollTo("records")}>Medical Records</button>
            <button onClick={() => scrollTo("location")}>Location</button>
          </nav>

          <div className="nav-actions">
            {currentUser ? (
              <>
                <button className="text-button" onClick={logout}>Log out</button>
                <button className="primary-button small" onClick={() => scrollTo("records")}>
                  {currentUser.fullName.split(" ")[0]}
                </button>
              </>
            ) : (
              <>
                <button className="text-button" onClick={() => openAuth("login")}>Log in</button>
                <button className="primary-button small" onClick={() => openAuth("signup")}>
                  Get started
                </button>
              </>
            )}
          </div>
          <button
            className="menu-button"
            onClick={() => setMenuOpen((value) => !value)}
            aria-label="Toggle navigation"
          >
            {menuOpen ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <main>
        <section className="hero" id="home">
          <div className="hero-glow one" />
          <div className="hero-glow two" />
          <div className="container hero-grid">
            <div className="hero-copy">
              <div className="eyebrow"><span /> Healthcare made simpler</div>
              <h1>Your health,<br /><em>one click away.</em></h1>
              <p>
                Book appointments, check your live queue position and access your medical
                records — all from one secure portal.
              </p>
              <div className="hero-actions">
                <button className="primary-button" onClick={() => scrollTo("booking")}>
                  Book an appointment <ArrowRight size={18} />
                </button>
                <button className="secondary-button" onClick={() => openAuth("login")}>
                  Patient login
                </button>
              </div>
              <div className="trust-row">
                <div className="avatars">
                  <span>AS</span><span>MK</span><span>JP</span>
                </div>
                <div>
                  <strong>Trusted by 12,000+ patients</strong>
                  <small>★★★★★ <span>4.9 patient rating</span></small>
                </div>
              </div>
            </div>

            <div className="booking-card" id="booking">
              <div className="booking-heading">
                <span className="icon-bubble"><CalendarDays /></span>
                <div>
                  <span>QUICK BOOKING</span>
                  <h2>Book an appointment</h2>
                </div>
              </div>
              <form onSubmit={handleBooking}>
                <label>
                  <span>Choose a department</span>
                  <div className="select-wrap">
                    <Stethoscope size={18} />
                    <select name="department" required defaultValue="">
                      <option value="" disabled>Select department</option>
                      <option>Cardiology</option>
                      <option>Neurology</option>
                      <option>Orthopedics</option>
                      <option>General Medicine</option>
                      <option>Pediatrics</option>
                    </select>
                    <ChevronDown size={16} />
                  </div>
                </label>
                <label>
                  <span>Preferred date</span>
                  <div className="input-wrap">
                    <CalendarDays size={18} />
                    <input name="appointmentDate" type="date" required />
                  </div>
                </label>
                <button className="primary-button full" type="submit">
                  Find available doctors <ArrowRight size={18} />
                </button>
              </form>
              <p className="booking-help"><ShieldCheck size={15} /> Your information is private and secure.</p>
            </div>
          </div>
        </section>

        <section className="services section" id="services">
          <div className="container">
            <div className="section-heading centered">
              <span className="kicker">Everything you need</span>
              <h2>Healthcare, without the hassle.</h2>
              <p>Simple tools designed around you, so you can focus on feeling better.</p>
            </div>
            <div className="service-grid">
              {services.map(({ icon: Icon, title, text }, index) => (
                <article className="service-card" key={title}>
                  <span className={`service-icon color-${index + 1}`}><Icon /></span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                  <button onClick={() => scrollTo(index === 0 ? "booking" : index === 1 ? "queue" : "records")}>
                    Learn more <ArrowRight size={16} />
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="queue-section section" id="queue">
          <div className="container queue-grid">
            <div className="queue-copy">
              <span className="kicker">Live patient queue</span>
              <h2>Skip the waiting room.<br />Know when it’s your turn.</h2>
              <p>
                Follow your place in the queue in real time. We’ll keep you updated so you
                can arrive exactly when you’re needed.
              </p>
              <ul className="feature-list">
                <li><Check /> Real-time queue position</li>
                <li><Check /> Accurate estimated wait time</li>
                <li><Check /> Instant status notifications</li>
              </ul>
              <button className="primary-button" onClick={handleQueueCheck}>
                Check my queue <ArrowRight size={18} />
              </button>
            </div>

            <div className="queue-card">
              <div className="queue-card-head">
                <div>
                  <small>CARDIOLOGY • ROOM 204</small>
                  <h3>Live queue</h3>
                </div>
                <span className="live-badge"><i /> Live</span>
              </div>
              <div className="current-token">
                <div>
                  <small>NOW SERVING</small>
                  <strong>{queueData.currentToken}</strong>
                </div>
                <div className="pulse-icon"><Activity /></div>
              </div>
              <div className="queue-list">
                {queueData.entries.map((item) => (
                  <div className={`queue-item ${item.isCurrentUser ? "you" : ""}`} key={item.id}>
                    <span className="token">{item.token}</span>
                    <div>
                      <strong>{item.patientName}</strong>
                      <small>{item.department}</small>
                    </div>
                    <div className="queue-time">
                      <strong>{item.waitMinutes === 0 ? "Now" : `${item.waitMinutes} min`}</strong>
                      <small>{item.status}</small>
                    </div>
                  </div>
                ))}
              </div>
              <div className="queue-note"><Clock3 size={16} /> Updated just now</div>
            </div>
          </div>
        </section>

        <section className="records-section section" id="records">
          <div className="container records-grid">
            <div className="records-preview">
              <div className="records-top">
                <div>
                  <span>MEDICAL RECORDS</span>
                  <h3>Good morning, {currentUser?.fullName.split(" ")[0] || "Patient"}</h3>
                </div>
                <span className="profile-dot">{userInitials}</span>
              </div>
              <div className="record-summary">
                <div><span>Next appointment</span><strong>{appointmentDate}</strong></div>
                <div><span>Department</span><strong>{nextAppointment?.department || "Not booked"}</strong></div>
              </div>
              <div className="record-tabs">
                <button className="active">Recent reports</button>
                <button>Prescriptions</button>
              </div>
              {records.length > 0 ? records.slice(0, 2).map((record, index) => (
                <div className="report-row" key={record.id}>
                  <span className={`report-icon ${index > 0 ? "blue" : ""}`}>
                    {index > 0 ? <HeartPulse /> : <Activity />}
                  </span>
                  <div>
                    <strong>{record.title}</strong>
                    <small>{new Date(`${record.recordDate}T00:00:00`).toLocaleDateString("en-IN")} · {record.doctor}</small>
                  </div>
                  <button onClick={() => setNotice(record.summary || "No summary is available.")}>View</button>
                </div>
              )) : (
                <div className="report-row">
                  <div><strong>{token ? "No medical records yet" : "Log in to view your records"}</strong></div>
                </div>
              )}
            </div>

            <div className="records-copy">
              <span className="kicker">Medical records</span>
              <h2>Your health story,<br />always at your fingertips.</h2>
              <p>
                Securely access reports, prescriptions and visit summaries — wherever you are,
                whenever you need them.
              </p>
              <div className="security-pills">
                <span><LockKeyhole /> Secure session</span>
                <span><ShieldCheck /> Patient access control</span>
              </div>
              <button className="primary-button" onClick={openRecords}>
                Access my records <ArrowRight size={18} />
              </button>
            </div>
          </div>
        </section>

        <section className="location-section section" id="location">
          <div className="container location-grid">
            <div className="location-card">
              <div className="location-card-head">
                <span className="icon-bubble coral"><MapPin /></span>
                <div>
                  <span>FIND US</span>
                  <h2>Visit E-Hospital</h2>
                </div>
              </div>
              <div className="address">
                <MapPin />
                <div>
                  <strong>E-Hospital Medical Center</strong>
                  <p>12 Health Avenue, Central District<br />Ahmedabad, Gujarat 380001</p>
                </div>
              </div>
              <div className="contact-row">
                <a href="tel:+919876543210"><Phone /> +91 98765 43210</a>
                <a href="mailto:care@ehospital.example"><Mail /> care@ehospital.example</a>
              </div>
              <a
                className="directions-button"
                href="https://www.google.com/maps/dir/?api=1&destination=Ahmedabad+Gujarat"
                target="_blank"
                rel="noreferrer"
              >
                <LocateFixed /> Get directions
              </a>
            </div>
            <div className="map-frame">
              <iframe
                title="E-Hospital location on Google Maps"
                src="https://www.google.com/maps?q=Ahmedabad,+Gujarat&z=13&output=embed"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
              <span className="map-label"><Hospital /> E-Hospital</span>
            </div>
          </div>
        </section>

        <section className="cta-section">
          <div className="container cta">
            <div>
              <span>Ready to get started?</span>
              <h2>Better healthcare begins here.</h2>
            </div>
            <button className="cta-button" onClick={() => openAuth("signup")}>
              Create your account <ArrowRight />
            </button>
          </div>
        </section>
      </main>

      <footer>
        <div className="container footer-grid">
          <div>
            <div className="brand footer-brand"><span className="brand-mark"><HeartPulse /></span><span>E-Hospital</span></div>
            <p>Making healthcare simpler, safer and more human.</p>
          </div>
          <div><strong>Explore</strong><button onClick={() => scrollTo("services")}>Services</button><button onClick={() => scrollTo("queue")}>Patient queue</button><button onClick={() => scrollTo("records")}>Records</button></div>
          <div><strong>Support</strong><a href="tel:+919876543210">Emergency: 102</a><a href="mailto:care@ehospital.example">Contact support</a><button onClick={() => scrollTo("location")}>Hospital location</button></div>
          <div><strong>Hours</strong><p>Mon–Sat: 7:00 AM – 9:00 PM</p><p>Emergency: 24 / 7</p></div>
        </div>
        <div className="container footer-bottom">© 2026 E-Hospital Portal. All rights reserved.</div>
      </footer>

      {authOpen && (
        <div className="modal-backdrop" onMouseDown={() => setAuthOpen(false)}>
          <div className="auth-modal" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setAuthOpen(false)} aria-label="Close"><X /></button>
            <div className="auth-logo"><HeartPulse /></div>
            <span className="kicker">
              {authMode === "login" ? "Welcome back" : authMode === "signup" ? "Join E-Hospital" : authMode === "forgot" ? "Account recovery" : "Set a new password"}
            </span>
            <h2>
              {authMode === "login"
                ? "Sign in to your portal"
                : authMode === "signup"
                  ? "Create your account"
                  : authMode === "forgot"
                    ? "Reset your password"
                    : "Choose a new password"}
            </h2>
            <p>
              {authMode === "login"
                ? "Access your appointments and medical records."
                : authMode === "signup"
                  ? "Get secure access to care in just a few steps."
                  : authMode === "forgot"
                    ? "Enter your email to receive local reset instructions."
                    : "Use at least 6 characters for your new password."}
            </p>
            <form onSubmit={handleAuth}>
              {authMode === "signup" && (
                <label><span>Full name</span><div className="input-wrap"><UserRound /><input name="fullName" required placeholder="Your full name" /></div></label>
              )}

              {authMode !== "reset" && (
                <label><span>Email address</span><div className="input-wrap"><Mail /><input name="email" type="email" required placeholder="you@example.com" /></div></label>
              )}
              {authMode !== "forgot" && (
                <label><span>Password</span><div className="input-wrap"><LockKeyhole /><input name="password" type="password" minLength={6} required placeholder="Minimum 6 characters" /></div></label>
              )}
              <button className="primary-button full" type="submit" disabled={authBusy}>
                {authBusy
                  ? "Please wait…"
                  : authMode === "login"
                    ? "Log in securely"
                    : authMode === "signup"
                      ? "Create account"
                      : authMode === "forgot"
                        ? "Send reset instructions"
                        : "Update password"} <ArrowRight />
              </button>
            </form>
            {authMode === "login" && (
              <div className="demo-account-section">
                <div className="demo-account-heading">
                  <span>Demo accounts</span>
                  <small>One-click access to each interface</small>
                </div>
                <div className="demo-account-grid">
                  {demoAccounts.map((account) => (
                    <button
                      type="button"
                      className="demo-account"
                      onClick={() => handleDemoLogin(account.email, account.password)}
                      disabled={authBusy}
                      key={account.role}
                    >
                      <span className={`demo-role role-${account.role.split(" ")[0].toLowerCase()}`}>
                        {account.role === "Patient" ? <UserRound /> : account.role === "Doctor" ? <Stethoscope /> : <ShieldCheck />}
                      </span>
                      <span>
                        <strong>{account.role} demo</strong>
                        <small>{account.description}</small>
                        <em>{account.email} · {account.password}</em>
                      </span>
                      <ArrowRight />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="auth-switch">
              {authMode === "login" ? "New to E-Hospital?" : authMode === "forgot" ? "Remembered your password?" : "Already have an account?"}
              <button onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}>
                {authMode === "login" ? "Create account" : "Log in"}
              </button>
            </div>
            {authMode === "login" && (
              <button className="forgot-link" onClick={() => setAuthMode("forgot")}>Forgot password?</button>
            )}
          </div>
        </div>
      )}

      {recordsOpen && (
        <div className="modal-backdrop" onMouseDown={() => setRecordsOpen(false)}>
          <div className="records-modal" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setRecordsOpen(false)} aria-label="Close">
              <X />
            </button>
            <div className="records-modal-heading">
              <span className="auth-logo"><ShieldCheck /></span>
              <div>
                <span className="kicker">Secure medical records</span>
                <h2>Your records</h2>
              </div>
            </div>

            {records.length > 0 ? (
              <div className="records-modal-grid">
                <div className="record-list">
                  {records.map((record) => (
                    <button
                      className={selectedRecordId === record.id ? "active" : ""}
                      onClick={() => setSelectedRecordId(record.id)}
                      key={record.id}
                    >
                      <span><Activity /></span>
                      <div>
                        <strong>{record.title}</strong>
                        <small>{record.recordType} · {record.doctor}</small>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="record-detail">
                  {records.find((record) => record.id === selectedRecordId) ? (
                    (() => {
                      const record = records.find((item) => item.id === selectedRecordId)!;
                      return (
                        <>
                          <span className="kicker">{record.recordType}</span>
                          <h3>{record.title}</h3>
                          <p>{record.summary || "No summary is available for this record."}</p>
                          <dl>
                            <div><dt>Date</dt><dd>{new Date(`${record.recordDate}T00:00:00`).toLocaleDateString("en-IN")}</dd></div>
                            <div><dt>Doctor</dt><dd>{record.doctor}</dd></div>
                          </dl>
                        </>
                      );
                    })()
                  ) : (
                    <p>Select a record to view its details.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="empty-records">
                <ShieldCheck />
                <h3>No medical records available</h3>
                <p>Your records will appear here when your hospital adds them.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {notice && <div className="toast"><Check /> {notice}</div>}
    </div>
  );
}

export default App;
