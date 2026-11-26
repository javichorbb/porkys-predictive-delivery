import { useCallback, useEffect, useState, type ReactNode } from 'react';

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bike,
  Calendar,
  Check,
  ChevronDown,
  Clock3,
  CloudRain,
  Download,
  Filter,
  Gift,
  UtensilsCrossed,
  LayoutDashboard,
  LockKeyhole,
  LogIn,
  MapPin,
  Menu,
  Minus,
  MoreVertical,
  Phone,
  Plus,
  ShoppingBag,
  Sparkles,
  Target,
  Thermometer,
  TrendingUp,
  UserRound,
  Users,
  X,
} from 'lucide-react';

import { supabase } from '@/lib/supabase';

type View = 'overview' | 'orders' | 'demand' | 'deliveries';
type OrderStatus = 'Pendiente' | 'En preparación' | 'En camino' | 'Entregado';
type UserRole = 'admin' | 'empleado' | 'repartidor' | 'cliente';
type UserProfile = { id: string; nombre: string; apellido: string; rol: UserRole; activo: boolean };
type Order = {
  id: string;
  customer: string;
  time: string;
  products: string;
  total: string;
  status: OrderStatus;
  delivery: string;
  createdAt?: string;
};

type Product = {
  id: number;
  name: string;
  price: number;
  category: string;
};

type CartItem = Product & { quantity: number };
type NewOrder = { customerName: string; phone: string; address: string; items: CartItem[]; total: number };
type ForecastPoint = { date: string; hour: number; linear_regression: number; knn: number; recommended: number };
type ForecastSummary = { total_knn: number; total_linear_regression: number; peak_hour: number; peak_demand: number; demand_level?: 'Alta' | 'Media' | 'Baja' };
type ForecastAlert = { type: 'warning' | 'info' | 'success'; message: string };
type ModelInfo = {
  knn_neighbors?: number;
  knn_distance?: string;
  metrics_test?: {
    knn?: { mae: number; rmse: number; mse?: number; r2: number };
    linear_regression?: { mae: number; rmse: number; mse?: number; r2: number };
  };
};
const PREDICTION_API = (import.meta.env.VITE_PREDICTION_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
type OrderStats = { received: number; pending: number; preparing: number; delivered: number; inTransit: number };

function getPeruNowParts() {
  const peruParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => peruParts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Math.min(23, Math.max(0, parseInt(get('hour'), 10) || 0)),
  };
}


function App() {
  const [view, setView] = useState<View>('overview');
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [orderFilter, setOrderFilter] = useState<'Todos' | OrderStatus>('Todos');
  const [orderList, setOrderList] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const loadProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('users')
      .select('id, nombre, apellido, rol, activo')
      .eq('id', userId)
      .single();
    if (error) throw new Error(`No se pudo cargar tu perfil: ${error.message}`);
    if (!data) throw new Error('Tu usuario no tiene un perfil registrado.');
    if (!data.activo) throw new Error('Tu cuenta está desactivada. Contacta con el administrador.');
    if (!['admin', 'empleado', 'repartidor', 'cliente'].includes(data.rol)) throw new Error('Tu cuenta tiene un rol no reconocido.');
    setProfile(data as UserProfile);
    setSignedIn(true);
  };

  useEffect(() => {
    let mounted = true;
    const restoreSession = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) console.error('Error recuperando sesión:', error);
      if (data.session?.user && mounted) {
        try { await loadProfile(data.session.user.id); }
        catch (profileError) {
          console.error(profileError);
          await supabase.auth.signOut();
          if (mounted) setAuthError(profileError instanceof Error ? profileError.message : 'No se pudo cargar el perfil.');
        }
      }
      if (mounted) setAuthLoading(false);
    };
    void restoreSession();
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) { setProfile(null); setSignedIn(false); }
    });
    return () => { mounted = false; authListener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!signedIn || !profile) return;
    const loadData = async () => {
      const { data: productData, error: productError } = await supabase
        .from('producto').select('id_producto, nombre, precio, disponible')
        .eq('disponible', true).order('nombre');
      if (productError) console.error('Error cargando productos:', productError);
      else setProducts((productData ?? []).map((p) => ({ id: Number(p.id_producto), name: p.nombre, price: Number(p.precio), category: 'Producto' })));

      const { data: orderData, error: orderError } = await supabase
        .from('pedido').select('id_pedido, fecha_hora, estado, total, id_cliente')
        .order('fecha_hora', { ascending: false });
      if (orderError) { console.error('Error cargando pedidos:', orderError); return; }
      const savedOrders: Order[] = await Promise.all((orderData ?? []).map(async (order) => {
        const [{ data: customer }, { data: details }] = await Promise.all([
          supabase.from('cliente').select('nombre, apellido').eq('id_cliente', order.id_cliente).maybeSingle(),
          supabase.from('detalle_pedido').select('cantidad, id_producto').eq('id_pedido', order.id_pedido),
        ]);
        const ids = (details ?? []).map((detail) => detail.id_producto);
        const { data: detailProducts } = ids.length
          ? await supabase.from('producto').select('id_producto, nombre').in('id_producto', ids)
          : { data: [] };
        const names = (details ?? []).map((detail) => {
          const product = detailProducts?.find((item) => item.id_producto === detail.id_producto);
          return `${detail.cantidad}x ${product?.nombre ?? 'Producto'}`;
        });

        // Formato seguro en hora de Perú (UTC-5)
        const rawDate = order.fecha_hora;
        const iso = rawDate && (rawDate.endsWith('Z') || rawDate.includes('+') || (rawDate.includes('-') && rawDate.lastIndexOf('-') > 10))
          ? rawDate
          : `${rawDate}Z`;
        const timePeru = rawDate ? new Date(iso).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' }) : '--:--';

        return {
          id: `PED-${order.id_pedido}`,
          customer: customer ? `${customer.nombre} ${customer.apellido}` : 'Cliente',
          time: timePeru,
          products: names.join(', '), total: `S/ ${Number(order.total).toFixed(2)}`,
          status: order.estado as OrderStatus, delivery: 'Sin asignar',
          createdAt: order.fecha_hora,
        };
      }));
      setOrderList(savedOrders);
    };
    void loadData();
  }, [signedIn, profile]);

  const handleLogin = async () => {
    setLoginLoading(true); setAuthError('');
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error('Credenciales inválidas. Acceso denegado.');
      if (!data.user) throw new Error('Credenciales inválidas. Acceso denegado.');
      await loadProfile(data.user.id);
      setPassword('');
    } catch (error) {
      console.error('Error iniciando sesión:', error);
      setAuthError(error instanceof Error ? error.message : 'Credenciales inválidas. Acceso denegado.');
      await supabase.auth.signOut();
    } finally { setLoginLoading(false); setAuthLoading(false); }
  };

  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) { setAuthError(`No se pudo cerrar sesión: ${error.message}`); return; }
    setProfile(null); setSignedIn(false); setPassword('');
  };

  useEffect(() => {
    if (authLoading) return;
    if (!signedIn || !profile) {
      if (window.location.pathname !== '/login') {
        window.history.replaceState(null, '', '/login');
      }
    } else if (window.location.pathname === '/login') {
      window.history.replaceState(null, '', '/');
    }
  }, [authLoading, signedIn, profile]);

  if (authLoading) return <div className="login-screen"><section className="login-panel"><p>Comprobando sesión…</p></section></div>;
  if (!signedIn || !profile) {
    return <LoginScreen email={email} password={password} onEmailChange={setEmail} onPasswordChange={setPassword} onSubmit={handleLogin} loading={loginLoading} error={authError} />;
  }

  const filteredOrders = orderFilter === 'Todos' ? orderList : orderList.filter((order) => order.status === orderFilter);

  const stats: OrderStats = { received: orderList.length, pending: orderList.filter((order) => order.status === 'Pendiente').length, preparing: orderList.filter((order) => order.status === 'En preparación').length, delivered: orderList.filter((order) => order.status === 'Entregado').length, inTransit: orderList.filter((order) => order.status === 'En camino').length };

  const saveOrder = async (newOrder: NewOrder) => {
    try {
      const nameParts = newOrder.customerName.trim().split(/\s+/);
      const { data, error } = await supabase.rpc('registrar_pedido', {
        p_nombre: nameParts[0],
        p_apellido: nameParts.slice(1).join(' ') || 'Sin apellido',
        p_telefono: newOrder.phone.trim(),
        p_direccion: newOrder.address.trim(),
        p_items: newOrder.items.map((item) => ({
          id_producto: item.id,
          cantidad: item.quantity,
          precio_unitario: item.price,
        })),
      });
      if (error) throw error;
      const created = Array.isArray(data) ? data[0] : data;
      if (!created) throw new Error('Supabase no devolvió el pedido creado.');

      const savedOrder: Order = {
        id: `PED-${created.id_pedido}`,
        customer: newOrder.customerName.trim(),
        time: new Date(created.fecha_hora).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
        products: newOrder.items.map((item) => `${item.quantity}x ${item.name}`).join(', '),
        total: `S/ ${Number(created.total).toFixed(2)}`,
        status: 'Pendiente',
        delivery: 'Sin asignar',
        createdAt: created.fecha_hora,
      };
      setOrderList((current) => [savedOrder, ...current]);
      return true;
    } catch (error) {
      console.error('Error guardando pedido:', error);
      return false;
    }
  };

  const updateOrderStatus = async (orderCode: string, status: OrderStatus) => {
    const id = Number(orderCode.replace('PED-', ''));
    if (!Number.isInteger(id)) return;
    const { error } = await supabase.from('pedido').update({ estado: status }).eq('id_pedido', id);
    if (error) {
      console.error('Error actualizando estado:', error);
      window.alert(`No se pudo actualizar el pedido: ${error.message}`);
      return;
    }
    setOrderList((current) => current.map((order) => order.id === orderCode ? { ...order, status } : order));
  };

  return (
    <div className="app-shell">
      <Sidebar view={view} onChange={setView} />
      <main className="main-content">
        <Topbar profile={profile} onSignOut={handleSignOut} />
        <div className="page-content">
          {view === 'overview' && <Overview stats={stats} rows={orderList} onNewOrder={() => setShowNewOrder(true)} onViewOrders={() => setView('orders')} />}
          {view === 'orders' && (
            <OrdersView
              orders={filteredOrders}
              stats={stats}
              filter={orderFilter}
              onFilterChange={setOrderFilter}
              onNewOrder={() => setShowNewOrder(true)}
              onStatusChange={updateOrderStatus}
            />
          )}

          {view === 'demand' && <DemandView />}
          {view === 'deliveries' && <DeliveriesView orders={orderList} />}
        </div>
      </main>
      {showNewOrder && <NewOrderModal products={products} onClose={() => setShowNewOrder(false)} onSaved={saveOrder} />}
    </div>
  );

}

function LoginScreen({ email, password, onEmailChange, onPasswordChange, onSubmit, loading, error }: { email: string; password: string; onEmailChange: (value: string) => void; onPasswordChange: (value: string) => void; onSubmit: () => void; loading: boolean; error: string }) {
  return (
    <div className="login-screen split-restaurant">
      <section className="login-photo-side">
        <img src="/polleria-hero.jpg" alt="Pollo a la brasa y parrillas Porky's" />
        <div className="login-photo-overlay">
          <span className="photo-eyebrow">POLLERÍA &amp; PARRILLAS</span>
          <h2>Porky's</h2>
          <p>Tradición a la brasa · Gestión integral de salón, cocina y delivery</p>
        </div>
      </section>

      <section className="login-form-side">
        <div className="login-card formal-card">
          <div className="restaurant-title">
            <span className="portal-tag">PORTAL OPERATIVO</span>
            <h1 className="brand-name-login">Iniciar sesión</h1>
            <p className="login-subtitle">Ingresa con tu cuenta de Porky's para gestionar pedidos y entregas.</p>
          </div>

          <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
            <label>Correo electrónico</label>
            <div className="input-with-icon">
              <UserRound size={16} />
              <input required type="email" placeholder="nombre@porkys.pe" value={email} onChange={(event) => onEmailChange(event.target.value)} />
            </div>

            <label>Contraseña</label>
            <div className="input-with-icon">
              <LockKeyhole size={16} />
              <input required minLength={4} type="password" placeholder="••••••••" value={password} onChange={(event) => onPasswordChange(event.target.value)} />
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button className="primary-button login-button" type="submit" disabled={loading}>
              <LogIn size={16} /> {loading ? 'Verificando…' : 'Ingresar'}
            </button>
          </form>

          <div className="login-footer">
            Porky's Pollería &amp; Parrillas · Uso interno
          </div>
        </div>
      </section>
    </div>
  );
}

function Sidebar({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const items: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Inicio', icon: LayoutDashboard },
    { id: 'orders', label: 'Pedidos', icon: ShoppingBag },
    { id: 'demand', label: 'Demanda', icon: BarChart3 },
    { id: 'deliveries', label: 'Entregas', icon: Bike },
  ];
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="brand-name">Porky's</span>
        <small>POLLERÍA &amp; PARRILLAS</small>
      </div>
      <nav>
        {items.map(({ id, label, icon: Icon }) => (
          <button key={id} className={view === id ? 'nav-item active' : 'nav-item'} onClick={() => onChange(id)}>
            <Icon size={18} />
            {label}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-illustration">
          <UtensilsCrossed size={34} strokeWidth={1.4} />
          <span>Cocina y delivery al día</span>
        </div>
      </div>
    </aside>
  );
}

function Topbar({ profile, onSignOut }: { profile: UserProfile; onSignOut: () => void }) {
  const fullName = `${profile.nombre} ${profile.apellido}`.trim();
  const initials = `${profile.nombre.charAt(0)}${profile.apellido.charAt(0)}`.toUpperCase();
  const roleLabel: Record<UserRole, string> = { admin: 'Administrador', empleado: 'Empleado', repartidor: 'Repartidor', cliente: 'Cliente' };
  return <header className="topbar"><div className="mobile-menu"><Menu size={21} /></div><div className="breadcrumb"><span>Operaciones</span><b>/</b><strong>Panel de control</strong></div><div className="topbar-actions"><button className="icon-button notification"><Bell size={18} /><i>3</i></button><button className="profile-button" onClick={onSignOut} title="Cerrar sesión"><span className="avatar">{initials}</span><span><strong>{fullName}</strong><small>{roleLabel[profile.rol]} · Cerrar sesión</small></span><ChevronDown size={15} /></button></div></header>;
}


function Overview({ stats, rows, onNewOrder, onViewOrders }: { stats: OrderStats; rows: Order[]; onNewOrder: () => void; onViewOrders: () => void }) {
  const today = new Date().toLocaleDateString('es-PE', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  });

  const statusData = [
    { label: 'Pendientes', value: stats.pending, color: '#b52d32' },
    { label: 'En preparación', value: stats.preparing, color: '#4b8bd5' },
    { label: 'En camino', value: stats.inTransit, color: '#e9ad45' },
    { label: 'Entregados', value: stats.delivered, color: '#62ad59' },
  ];

  const totalStatus = statusData.reduce((sum, item) => sum + item.value, 0);
  const radius = 43;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const segments = statusData.map((item) => {
    const length = totalStatus ? (item.value / totalStatus) * circumference : 0;
    const segment = { ...item, length, offset };
    offset += length;
    return segment;
  });

  const toLimaDateKey = (dateInput: Date | string) => {
    const raw = typeof dateInput === 'string'
      ? (dateInput.endsWith('Z') || dateInput.includes('+') || (dateInput.includes('-') && dateInput.lastIndexOf('-') > 10)
        ? dateInput
        : `${dateInput}Z`)
      : dateInput;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  };

  const dailyData = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setDate(day.getDate() - (6 - index));
    const dayKey = toLimaDateKey(day);

    const count = rows.filter((order) => order.createdAt && toLimaDateKey(order.createdAt) === dayKey).length;

    return {
      label: day.toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'short' }).replace('.', ''),
      count,
      key: dayKey,
    };
  });

  const maxDaily = Math.max(1, ...dailyData.map((item) => item.count));

  return (
    <>
      <PageHeading
        eyebrow={today}
        title="Resumen operativo"
        subtitle="Indicadores calculados a partir de los pedidos registrados."
        action={
          <>
            <button className="secondary-button" onClick={onViewOrders}>
              <ShoppingBag size={16} /> Ver pedidos
            </button>
            <button className="primary-button" onClick={onNewOrder}>
              <Plus size={16} /> Registrar pedido
            </button>
          </>
        }
      />

      <div className="metric-grid">
        <MetricCard label="Pedidos registrados" value={String(stats.received)} trend="Total cargado" icon={ShoppingBag} tone="red" />
        <MetricCard label="Pedidos pendientes" value={String(stats.pending)} trend="Requieren atención" icon={Clock3} tone="amber" />
        <MetricCard label="En preparación" value={String(stats.preparing)} trend="En cocina" icon={UtensilsCrossed} tone="blue" />
        <MetricCard label="En camino" value={String(stats.inTransit)} trend="En reparto" icon={Bike} tone="green" />
      </div>

      <div
        className="overview-grid"
        style={{
          marginTop: 20,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.45fr) minmax(280px, 1fr)',
          gap: 16,
        }}
      >
        {/* Gráfico de pedidos de los últimos 7 días */}
        <section className="panel" style={{ padding: 20, minWidth: 0 }}>
          <PanelHeading title="Pedidos de los últimos 7 días" action="Datos reales" />

          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            color: '#929292',
            fontSize: 12,
            margin: '12px 0 4px',
          }}>
            <span>Pedidos por día</span>
            <strong style={{ color: '#6b3030' }}>
              {dailyData.reduce((sum, item) => sum + item.count, 0)} esta semana
            </strong>
          </div>

          <svg viewBox="0 0 380 140" role="img" aria-label="Pedidos por día durante los últimos siete días" style={{ width: '100%' }}>
            <line x1="15" y1="105" x2="365" y2="105" stroke="#eeeeee" />
            <line x1="15" y1="65" x2="365" y2="65" stroke="#f2f2f2" strokeDasharray="4 4" />
            <line x1="15" y1="25" x2="365" y2="25" stroke="#f2f2f2" strokeDasharray="4 4" />

            <polyline
              points={dailyData.map((item, index) => {
                const x = 24 + index * 55;
                const y = 105 - (item.count / maxDaily) * 78;
                return `${x},${y}`;
              }).join(' ')}
              fill="none"
              stroke="#b52d32"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {dailyData.map((item, index) => {
              const x = 24 + index * 55;
              const y = 105 - (item.count / maxDaily) * 78;

              return (
                <g key={item.key}>
                  <circle cx={x} cy={y} r="4.5" fill="#8f191d" />
                  <text x={x} y={Math.max(12, y - 9)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#522124">
                    {item.count}
                  </text>
                  <text x={x} y="128" textAnchor="middle" fontSize="10.5" fill="#6b5c58">
                    {item.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        {/* Gráfico circular de estados */}
        <section className="panel" style={{ padding: 20 }}>
          <PanelHeading title="Estado de pedidos" action="Distribución actual" />

          {totalStatus === 0 ? (
            <p style={{ color: '#8b8b8b', padding: '28px 0' }}>
              No hay pedidos registrados.
            </p>
          ) : (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-around',
              gap: 18,
              flexWrap: 'wrap',
              padding: '12px 0',
            }}>
              <div style={{ position: 'relative', width: 142, height: 142, flex: '0 0 142px' }}>
                <svg viewBox="0 0 120 120" width="142" height="142" role="img" aria-label="Distribución de estados de pedidos">
                  <circle cx="60" cy="60" r={radius} fill="none" stroke="#eeeeee" strokeWidth="16" />

                  {segments.map((segment) => (
                    <circle
                      key={segment.label}
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke={segment.color}
                      strokeWidth="16"
                      strokeDasharray={`${segment.length} ${circumference - segment.length}`}
                      strokeDashoffset={-segment.offset}
                      transform="rotate(-90 60 60)"
                    />
                  ))}
                </svg>

                <div style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeContent: 'center',
                  textAlign: 'center',
                }}>
                  <strong style={{ fontSize: 23, color: '#542d2d' }}>{totalStatus}</strong>
                  <span style={{ fontSize: 10, color: '#999' }}>pedidos</span>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 11, minWidth: 130 }}>
                {statusData.map((item) => (
                  <div key={item.label} style={{
                    display: 'grid',
                    gridTemplateColumns: '10px 1fr auto',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12,
                    color: '#777',
                  }}>
                    <span style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: item.color,
                    }} />
                    <span>{item.label}</span>
                    <strong style={{ color: '#4b4141' }}>{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Tabla de pedidos recientes */}
      <section className="panel full-panel" style={{ marginTop: 20 }}>
        <PanelHeading
          title="Pedidos recientes"
          action={<button className="panel-action" onClick={onViewOrders}>Ver todos</button>}
        />
        {rows.length ? (
          <OrderTable rows={rows.slice(0, 8)} compact />
        ) : (
          <p>Aún no hay pedidos registrados. Utiliza «Registrar pedido» para crear el primero.</p>
        )}
      </section>
    </>
  );
}


function OrdersView({ orders: visibleOrders, stats, filter, onFilterChange, onNewOrder, onStatusChange }: { orders: Order[]; stats: OrderStats; filter: 'Todos' | OrderStatus; onFilterChange: (filter: 'Todos' | OrderStatus) => void; onNewOrder: () => void; onStatusChange: (id: string, status: OrderStatus) => Promise<void> }) {
  const [exporting, setExporting] = useState(false);

  const exportBackupJson = async () => {
    setExporting(true);
    try {
      const [
        { data: pedidos },
        { data: ejecuciones },
        { data: predicciones },
      ] = await Promise.all([
        supabase.from('pedido').select('*').order('fecha_hora', { ascending: false }),
        supabase.from('ejecucion_prediccion').select('*').order('fecha_generacion', { ascending: false }),
        supabase.from('prediccion_demanda').select('*').order('periodo_predicho', { ascending: true }),
      ]);

      const payload = {
        exported_at: new Date().toISOString(),
        source: 'Supabase Cloud (Porky\'s MVP)',
        pedidos: pedidos ?? [],
        ejecuciones_prediccion: ejecuciones ?? [],
        predicciones_demanda: predicciones ?? [],
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `porkys-respaldo-${getPeruNowParts().date}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error exportando respaldo:', err);
      window.alert('No se pudo exportar el respaldo JSON desde Supabase.');
    } finally {
      setExporting(false);
    }
  };

  return <>
    <PageHeading
      eyebrow="Operaciones / Pedidos"
      title="Gestión de pedidos"
      subtitle="Registra, organiza y actualiza el estado de cada solicitud."
      action={<>
        <button className="secondary-button" onClick={() => void exportBackupJson()} disabled={exporting}>
          <Download size={15} /> {exporting ? 'Exportando…' : 'Exportar respaldo (JSON)'}
        </button>
        <button className="primary-button" onClick={onNewOrder}><Plus size={16} /> Registrar pedido</button>
      </>}
    />
    <div className="metric-grid four">
      <MetricCard label="Recibidos" value={String(stats.received)} trend="Total registrado" icon={ShoppingBag} tone="red" />
      <MetricCard label="Pendientes" value={String(stats.pending)} trend="Por atender" icon={Clock3} tone="amber" />
      <MetricCard label="En preparación" value={String(stats.preparing)} trend="En cocina" icon={UtensilsCrossed} tone="blue" />
      <MetricCard label="Entregados" value={String(stats.delivered)} trend="Completados" icon={Check} tone="green" />
    </div>
    <section className="panel full-panel" style={{ marginTop: 20 }}>
      <div className="table-toolbar"><div className="filter-group"><Filter size={15} />{(['Todos', 'Pendiente', 'En preparación', 'En camino', 'Entregado'] as const).map((option) => <button key={option} className={filter === option ? 'filter-option active' : 'filter-option'} onClick={() => onFilterChange(option)}>{option}</button>)}</div></div>
      {visibleOrders.length ? <OrderTable rows={visibleOrders} onStatusChange={onStatusChange} /> : <p>No hay pedidos para mostrar con este filtro.</p>}
    </section>
  </>;
}


function DemandView() {
  const initialNow = getPeruNowParts();
  const [forecast, setForecast] = useState<ForecastPoint[]>([]);
  const [summary, setSummary] = useState<ForecastSummary | null>(null);
  const [alerts, setAlerts] = useState<ForecastAlert[]>([]);
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showTable, setShowTable] = useState(true);
  const [hoveredLineIdx, setHoveredLineIdx] = useState<number | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  const [startDate, setStartDate] = useState(initialNow.date);
  const [startHour, setStartHour] = useState(String(initialNow.hour));
  const [promotion, setPromotion] = useState(false);
  const [temperature, setTemperature] = useState('22');
  const [rain, setRain] = useState(false);
  const [holiday, setHoliday] = useState(false);

  const loadModelInfo = useCallback(async () => {
    try {
      const response = await fetch(`${PREDICTION_API}/model-info`);
      if (response.ok) {
        const info = (await response.json()) as ModelInfo;
        setModelInfo(info);
      }
    } catch {
      // Si la API aún no responde, el error principal lo mostrará runForecast
    }
  }, []);

  const runForecast = useCallback(async (
    simDate = startDate,
    simHour = startHour,
    simPromotion = promotion,
    simTemperature = temperature,
    simRain = rain,
    simHoliday = holiday,
  ) => {
    setLoading(true); setError('');
    try {
      const parsedHour = Math.min(23, Math.max(0, parseInt(simHour, 10) || 0));
      const response = await fetch(`${PREDICTION_API}/forecast`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start_date: simDate,
          start_hour: parsedHour,
          horizon: 24,
          promotion: simPromotion,
          temperature: Number(simTemperature),
          rain: simRain,
          holiday: simHoliday,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `La API respondió ${response.status}`);
      }
      const result = await response.json();
      setForecast(result.predictions ?? []);
      setSummary(result.summary ?? null);
      setAlerts(result.alerts ?? []);

      // Guardar con offset explícito -05:00 (UTC-5 Perú)
      const rows = (result.predictions ?? []).map((point: ForecastPoint) => ({
        periodo_predicho: `${point.date}T${String(point.hour).padStart(2, '0')}:00:00-05:00`,
        cantidad_estimada: point.knn,
      }));
      const kUsed = modelInfo?.knn_neighbors ?? 5;
      const { error: saveError } = await supabase.rpc('guardar_predicciones', {
        p_algoritmo: `KNN (k=${kUsed}, Manhattan)`, p_predicciones: rows,
      });
      if (saveError) throw new Error(`Pronóstico generado, pero no se pudo guardar en Supabase: ${saveError.message}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el pronóstico.');
    } finally { setLoading(false); }
  }, [startDate, startHour, promotion, temperature, rain, holiday, modelInfo]);

  useEffect(() => {
    void loadModelInfo();
  }, [loadModelInfo]);

  // Se actualiza automáticamente ante cualquier cambio en las variables de simulación
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runForecast(startDate, startHour, promotion, temperature, rain, holiday);
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, startHour, promotion, temperature, rain, holiday]);

  const peakLabel = summary ? `${String(summary.peak_hour).padStart(2, '0')}:00` : '—';
  const knnMetrics = modelInfo?.metrics_test?.knn;
  const lrMetrics = modelInfo?.metrics_test?.linear_regression;
  const kNeighbors = modelInfo?.knn_neighbors ?? 5;
  const r2Pct = knnMetrics ? `${(knnMetrics.r2 * 100).toFixed(1)}%` : '—';
  const r2Subtitle = knnMetrics ? `KNN (k=${kNeighbors}) · MAE: ${knnMetrics.mae.toFixed(2)}` : 'Cargando métricas…';
  const maeReductionPct = knnMetrics && lrMetrics && lrMetrics.mae > 0
    ? (((lrMetrics.mae - knnMetrics.mae) / lrMetrics.mae) * 100).toFixed(1)
    : null;

  // Preparación de datos para los gráficos SVG
  const maxVal = Math.max(
    10,
    ...forecast.map((p) => Math.max(p.knn, p.linear_regression)),
  );
  const yCeiling = Math.ceil(maxVal / 5) * 5;
  const chartW = 600;
  const chartH = 200;
  const padX = 12;
  const padY = 12;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const getPointXPx = (idx: number) =>
    padX + (forecast.length > 1 ? (idx / (forecast.length - 1)) * plotW : plotW / 2);
  const getPointYPx = (val: number) =>
    padY + plotH - (val / yCeiling) * plotH;

  const toCoords = (selector: (p: ForecastPoint) => number) =>
    forecast.map((p, idx) => `${getPointXPx(idx).toFixed(1)},${getPointYPx(selector(p)).toFixed(1)}`).join(' ');

  const knnLinePoints = forecast.length ? toCoords((p) => p.knn) : '';
  const lrLinePoints = forecast.length ? toCoords((p) => p.linear_regression) : '';
  const yTicks = [yCeiling, Math.round(yCeiling * 0.75), Math.round(yCeiling * 0.5), Math.round(yCeiling * 0.25), 0];

  return <>
    <PageHeading
      eyebrow="Análisis inteligente"
      title="Predicción de Demanda"
      subtitle="Análisis y pronóstico del servicio de delivery (actualización automática)"
      action={
        <span className="status-badge en-preparación" style={{ fontSize: 12, padding: '8px 14px' }}>
          {loading ? 'Calculando pronóstico…' : 'Sincronizado en vivo'}
        </span>
      }
    />

    {error && <p className="form-error" style={{ marginBottom: 14 }}>{error} Comprueba que FastAPI esté ejecutándose en {PREDICTION_API}.</p>}

    <div className="metric-grid four">
      <MetricCard
        label="Pedidos estimados (24h)"
        value={summary ? String(Math.round(summary.total_knn)) : '—'}
        trend="Próximas 24 horas (KNN)"
        icon={ShoppingBag}
        tone="red"
      />
      <MetricCard
        label="Hora pico esperada"
        value={peakLabel}
        trend="Según modelo KNN"
        icon={Clock3}
        tone="amber"
      />
      <MetricCard
        label="Nivel de demanda"
        value={summary?.demand_level ?? '—'}
        trend={summary ? `${Math.round(summary.peak_demand)} pedidos/hora` : 'Sin datos'}
        icon={TrendingUp}
        tone="green"
        positive={summary?.demand_level !== 'Baja'}
      />
      <MetricCard
        label="Ajuste del modelo (R²)"
        value={r2Pct}
        trend={r2Subtitle}
        icon={Target}
        tone="blue"
      />
    </div>

    {knnMetrics && lrMetrics && (
      <section className="panel model-compare-panel">
        <div className="model-compare-item winner">
          <div>
            <span className="compare-badge">MEJOR MODELO · MÁS PRECISO</span>
            <strong>KNN (k={kNeighbors}, Manhattan)</strong>
          </div>
          <div className="compare-metrics">
            <span>R²: <b>{(knnMetrics.r2 * 100).toFixed(1)}%</b></span>
            <span>MAE: <b>{knnMetrics.mae.toFixed(2)}</b></span>
            <span>RMSE: <b>{knnMetrics.rmse.toFixed(2)}</b></span>
          </div>
        </div>
        <div className="model-compare-item baseline">
          <div>
            <span className="compare-badge muted">MODELO BASE COMPARATIVO</span>
            <strong>Regresión Lineal Múltiple</strong>
          </div>
          <div className="compare-metrics">
            <span>R²: <b>{(lrMetrics.r2 * 100).toFixed(1)}%</b></span>
            <span>MAE: <b>{lrMetrics.mae.toFixed(2)}</b></span>
            <span>RMSE: <b>{lrMetrics.rmse.toFixed(2)}</b></span>
          </div>
        </div>
        {maeReductionPct && (
          <div className="model-compare-verdict">
            <strong>Conclusión:</strong> KNN reduce el error promedio (MAE) en <b>{maeReductionPct}%</b> frente a la Regresión Lineal.
          </div>
        )}
      </section>
    )}

    <div className="demand-layout">
      <div>
        {/* 1. Gráfico de líneas: KNN vs Regresión Lineal */}
        <section className="panel chart-panel">
          <PanelHeading title="Comparación de pronóstico: KNN vs. Regresión Lineal (24h)" action="Modelos reales" />
          <div className="legend">
            <span className="legend-item history" /> KNN (k={kNeighbors}, Manhattan)
            <span className="legend-item forecast" /> Regresión Lineal
          </div>
          <div className="line-chart" onMouseLeave={() => setHoveredLineIdx(null)}>
            <div className="chart-y-labels">
              {yTicks.map((val) => <span key={val}>{val}</span>)}
            </div>
            <div className="line-chart-plot">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} preserveAspectRatio="none" role="img" aria-label="Comparación de pronóstico KNN vs Regresión Lineal">
                <g className="grid-lines">
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = padY + plotH * ratio;
                    return <line key={ratio} x1={padX} y1={y} x2={chartW - padX} y2={y} />;
                  })}
                </g>
                {hoveredLineIdx !== null && forecast[hoveredLineIdx] && (
                  <line
                    x1={padX + (forecast.length > 1 ? (hoveredLineIdx / (forecast.length - 1)) * plotW : plotW / 2)}
                    y1={padY}
                    x2={padX + (forecast.length > 1 ? (hoveredLineIdx / (forecast.length - 1)) * plotW : plotW / 2)}
                    y2={padY + plotH}
                    stroke="#8f191d"
                    strokeOpacity="0.3"
                    strokeDasharray="3 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {lrLinePoints && <polyline className="forecast-line" points={lrLinePoints} />}
                {knnLinePoints && <polyline className="history-line" points={knnLinePoints} />}
                {forecast.map((point, idx) => {
                  const colW = forecast.length > 1 ? plotW / (forecast.length - 1) : plotW;
                  const cx = padX + (forecast.length > 1 ? (idx / (forecast.length - 1)) * plotW : plotW / 2);
                  return (
                    <rect
                      key={`${point.date}-${point.hour}`}
                      x={Math.max(0, cx - colW / 2)}
                      y={0}
                      width={colW}
                      height={chartH}
                      fill="transparent"
                      style={{ cursor: 'crosshair' }}
                      onMouseEnter={() => setHoveredLineIdx(idx)}
                    />
                  );
                })}
              </svg>

              {hoveredLineIdx !== null && forecast[hoveredLineIdx] && (() => {
                const pt = forecast[hoveredLineIdx];
                const leftPct = (getPointXPx(hoveredLineIdx) / chartW) * 100;
                const knnTopPct = (getPointYPx(pt.knn) / chartH) * 100;
                const lrTopPct = (getPointYPx(pt.linear_regression) / chartH) * 100;
                const alignRight = leftPct > 65;
                return (
                  <>
                    <span className="chart-dot lr" style={{ left: `${leftPct}%`, top: `${lrTopPct}%` }} />
                    <span className="chart-dot knn" style={{ left: `${leftPct}%`, top: `${knnTopPct}%` }} />
                    <div
                      className="chart-tooltip"
                      style={{
                        left: `${leftPct}%`,
                        transform: alignRight ? 'translate(-105%, -10px)' : 'translate(10px, -10px)',
                      }}
                    >
                      <strong>{pt.date} · {String(pt.hour).padStart(2, '0')}:00</strong>
                      <div className="tooltip-row"><i className="dot-knn" /> KNN: <b>{pt.knn.toFixed(1)}</b> pedidos</div>
                      <div className="tooltip-row"><i className="dot-lr" /> Regresión: <b>{pt.linear_regression.toFixed(1)}</b> pedidos</div>
                    </div>
                  </>
                );
              })()}
            </div>
            <div className="chart-x-labels aligned">
              {forecast.map((point, idx) => {
                if (idx % 3 !== 0) return null;
                const leftPct = (getPointXPx(idx) / chartW) * 100;
                return (
                  <span key={`${point.date}-${point.hour}`} style={{ left: `${leftPct}%` }}>
                    {String(point.hour).padStart(2, '0')}:00
                  </span>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Gráfico de barras: Demanda estimada por horas (KNN) */}
        <section className="panel bars-panel">
          <PanelHeading title="Demanda estimada por horas (KNN)" action="Pedidos/hora" />
          <div className="bar-chart" onMouseLeave={() => setHoveredBarIdx(null)}>
            {forecast.map((point, idx) => {
              const heightPct = Math.max(4, Math.round((point.knn / yCeiling) * 100));
              const isHovered = hoveredBarIdx === idx;
              return (
                <div
                  className={isHovered ? 'bar-column active' : 'bar-column'}
                  key={`${point.date}-${point.hour}`}
                  onMouseEnter={() => setHoveredBarIdx(idx)}
                >
                  {isHovered && (
                    <div className="bar-tooltip">
                      <strong>{String(point.hour).padStart(2, '0')}:00</strong>
                      <span>{point.knn.toFixed(1)} ped.</span>
                    </div>
                  )}
                  <div className="bar" style={{ height: `${heightPct}%` }} />
                  {idx % 2 === 0 && <span>{String(point.hour).padStart(2, '0')}</span>}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div className="demand-side">
        {/* Columna derecha 1: Variables consideradas */}
        <section className="panel variables-panel">
          <PanelHeading title="Variables consideradas" action="Simulación" />
          <div className="variable">
            <span className="variable-icon"><Calendar size={15} /></span>
            <div><strong>Fecha inicio</strong></div>
            <input className="var-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="variable">
            <span className="variable-icon"><Clock3 size={15} /></span>
            <div><strong>Hora inicio</strong></div>
            <input className="var-input small" type="number" min="0" max="23" value={startHour} onChange={(e) => setStartHour(e.target.value)} />
          </div>
          <div className="variable">
            <span className="variable-icon"><Thermometer size={15} /></span>
            <div><strong>Temperatura (°C)</strong></div>
            <input className="var-input small" type="number" min="-10" max="50" value={temperature} onChange={(e) => setTemperature(e.target.value)} />
          </div>
          <label className="variable var-toggle">
            <span className="variable-icon"><Gift size={15} /></span>
            <div><strong>Promoción activa</strong></div>
            <input type="checkbox" checked={promotion} onChange={(e) => setPromotion(e.target.checked)} />
          </label>
          <label className="variable var-toggle">
            <span className="variable-icon"><CloudRain size={15} /></span>
            <div><strong>Lluvia</strong></div>
            <input type="checkbox" checked={rain} onChange={(e) => setRain(e.target.checked)} />
          </label>
          <label className="variable var-toggle">
            <span className="variable-icon"><Sparkles size={15} /></span>
            <div><strong>Día feriado</strong></div>
            <input type="checkbox" checked={holiday} onChange={(e) => setHoliday(e.target.checked)} />
          </label>
        </section>

        {/* Columna derecha 2: Alertas y recomendaciones */}
        <section className="panel alerts-panel">
          <PanelHeading title="Alertas y recomendaciones" action="Operación" />
          {alerts.length ? (
            alerts.map((alert, idx) => {
              const cls = alert.type === 'warning' ? 'warning' : alert.type === 'success' ? 'success' : 'orange';
              const Icon = alert.type === 'warning' ? AlertTriangle : alert.type === 'success' ? Bike : UtensilsCrossed;
              return (
                <div className={`alert-row ${cls}`} key={idx}>
                  <Icon size={16} />
                  <span>{alert.message}</span>
                </div>
              );
            })
          ) : (
            <p className="empty-alerts">Actualiza la predicción para ver alertas operativas.</p>
          )}
        </section>
      </div>
    </div>

    {/* Tabla colapsable de pronóstico por hora + aviso académico */}
    <section className="panel full-panel" style={{ marginTop: 20 }}>
      <PanelHeading
        title="Pronóstico por hora (detalle numérico)"
        action={
          <button className="panel-action" onClick={() => setShowTable((prev) => !prev)}>
            {showTable ? 'Ocultar detalle' : 'Ver tabla horaria (24h)'}
          </button>
        }
      />
      <p className="academic-notice">
        Estimaciones académicas basadas en un conjunto de datos sintético; no representan datos reales de la empresa.
      </p>
      {showTable && (
        <div className="orders-table">
          <div className="order-row order-head"><span>Fecha</span><span>Hora</span><span>KNN</span><span>Regresión lineal</span><span>Modelo recomendado</span></div>
          {forecast.map((point) => (
            <div className="order-row" key={`${point.date}-${point.hour}`}>
              <span>{point.date}</span>
              <strong>{String(point.hour).padStart(2, '0')}:00</strong>
              <span>{point.knn.toFixed(1)}</span>
              <span>{point.linear_regression.toFixed(1)}</span>
              <strong>{point.recommended.toFixed(1)}</strong>
            </div>
          ))}
          {!forecast.length && !loading && <p>No hay pronósticos disponibles. Pulsa «Actualizar predicción».</p>}
        </div>
      )}
    </section>
  </>;
}

function DeliveriesView({ orders }: { orders: Order[] }) {
  const active = orders.filter((order) => order.status === 'En camino');
  return <>
    <PageHeading eyebrow="Operaciones / Logística" title="Seguimiento de entregas" subtitle="Pedidos que actualmente figuran como En camino." />
    <div className="metric-grid four"><MetricCard label="Entregas activas" value={String(active.length)} trend="Según pedidos registrados" icon={Bike} tone="green" positive /><MetricCard label="Sin asignar" value={String(active.filter((order) => order.delivery === 'Sin asignar').length)} trend="Requieren repartidor" icon={Users} tone="amber" /></div>
    <section className="panel full-panel" style={{ marginTop: 20 }}><PanelHeading title="Pedidos en reparto" action="Datos de Supabase" />{active.length ? <OrderTable rows={active} /> : <p>No hay pedidos en camino actualmente. Actualiza el estado de un pedido desde Gestión de pedidos.</p>}</section>
  </>;
}


function PageHeading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) { return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div><div className="heading-actions">{action}</div></div>; }
function MetricCard({ label, value, trend, icon: Icon, tone, positive }: { label: string; value: string; trend: string; icon: typeof ShoppingBag; tone: string; positive?: boolean }) { return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={20} /></div><div className="metric-info"><span>{label}</span><strong>{value}</strong><small className={positive ? 'positive' : ''}>{positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{trend}</small></div></article>; }
function PanelHeading({ title, action, onAction }: { title: string; action?: ReactNode; onAction?: () => void }) { return <div className="panel-heading"><h2>{title}</h2>{typeof action === 'string' ? <button className="panel-action" onClick={onAction}>{action}</button> : <span className="panel-action-label">{action}</span>}</div>; }
function StatusBadge({ status, label }: { status: OrderStatus; label?: string }) { return <span className={`status-badge ${status.toLowerCase().replace(/ /g, '-')}`}>{label || status}</span>; }
function OrderTable({ rows, compact = false, onStatusChange }: { rows: Order[]; compact?: boolean; onStatusChange?: (id: string, status: OrderStatus) => Promise<void> }) { return <div className={`orders-table ${compact ? 'compact' : ''}`}><div className="order-row order-head"><span>Código de pedido</span><span>Cliente</span><span>Hora</span><span>Productos</span><span>Estado</span><span>Repartidor</span><span /></div>{rows.map((order) => <div className="order-row" key={order.id}><strong>{order.id}</strong><span>{order.customer}</span><span>{order.time}</span><span className="product-cell">{order.products}</span><span>{onStatusChange ? <select aria-label={`Estado ${order.id}`} value={order.status} onChange={(event) => void onStatusChange(order.id, event.target.value as OrderStatus)}><option>Pendiente</option><option>En preparación</option><option>En camino</option><option>Entregado</option></select> : <StatusBadge status={order.status} />}</span><span>{order.delivery}</span><button className="icon-button"><MoreVertical size={16} /></button></div>)}</div>; }
function NewOrderModal({ products, onClose, onSaved }: { products: Product[]; onClose: () => void; onSaved: (order: NewOrder) => Promise<boolean> }) {
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<number | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const addProduct = () => {
    const product = products.find((item) => item.id === selectedProduct);
    if (!product) return;
    setCart((currentCart) => {
      const existingItem = currentCart.find((item) => item.id === product.id);
      if (existingItem) return currentCart.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      return [...currentCart, { ...product, quantity: 1 }];
    });
  };

  const changeQuantity = (productId: number, amount: number) => {
    setCart((currentCart) => currentCart.flatMap((item) => {
      if (item.id !== productId) return [item];
      const quantity = item.quantity + amount;
      return quantity > 0 ? [{ ...item, quantity }] : [];
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMessage('');
    const saved = await onSaved({ customerName: customer, phone, address, items: cart, total });
    if (saved) onClose();
    else setErrorMessage('No se pudo guardar el pedido. Intenta nuevamente.');
    setSaving(false);
  };

  return <div className="modal-backdrop" onClick={onClose}><div className="modal order-modal" onClick={(event) => event.stopPropagation()}><div className="modal-header"><div><span className="eyebrow">Nuevo registro</span><h2>Registrar pedido</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div><div className="order-modal-grid"><div><label>Cliente</label><div className="input-with-icon"><UserRound size={17} /><input autoFocus placeholder="Nombre del cliente" value={customer} onChange={(event) => setCustomer(event.target.value)} /></div><label>Teléfono</label><div className="input-with-icon"><Phone size={17} /><input placeholder="999 999 999" value={phone} onChange={(event) => setPhone(event.target.value)} /></div><label>Dirección de entrega</label><div className="input-with-icon"><MapPin size={17} /><input placeholder="Av. Principal 123" value={address} onChange={(event) => setAddress(event.target.value)} /></div></div><div className="cart-panel"><div className="cart-heading"><div><span className="eyebrow">Detalle de compra</span><h3>Carrito <span>{cart.reduce((sum, item) => sum + item.quantity, 0)}</span></h3></div><ShoppingBag size={20} /></div><div className="product-picker"><select value={selectedProduct ?? ''} onChange={(event) => setSelectedProduct(Number(event.target.value))}>
    <option value="" disabled>Seleccionar producto</option>
    {products.map((product) => <option key={product.id} value={product.id}>{product.name} · S/ {product.price.toFixed(2)}</option>)}
  </select><button className="primary-button add-product" onClick={addProduct}><Plus size={16} /> Añadir</button></div><div className="cart-items">{cart.length === 0 ? <div className="empty-cart"><ShoppingBag size={25} /><span>Selecciona un producto para comenzar</span></div> : cart.map((item) => <div className="cart-item" key={item.id}><div className="cart-item-copy"><strong>{item.name}</strong><span>S/ {item.price.toFixed(2)} c/u</span></div><div className="quantity-control"><button onClick={() => changeQuantity(item.id, -1)} aria-label={`Disminuir ${item.name}`}><Minus size={13} /></button><strong>{item.quantity}</strong><button onClick={() => changeQuantity(item.id, 1)} aria-label={`Aumentar ${item.name}`}><Plus size={13} /></button></div><strong className="cart-item-total">S/ {(item.price * item.quantity).toFixed(2)}</strong><button className="remove-item" onClick={() => setCart((currentCart) => currentCart.filter((cartItem) => cartItem.id !== item.id))} aria-label={`Eliminar ${item.name}`}><X size={15} /></button></div>)}</div><div className="cart-total"><span>Total del pedido</span><strong>S/ {total.toFixed(2)}</strong></div></div></div>{errorMessage && <p className="form-error">{errorMessage}</p>}<button className="primary-button modal-submit" onClick={handleSave} disabled={saving || !customer.trim() || cart.length === 0}><Check size={17} /> {saving ? 'Guardando…' : 'Guardar pedido'}</button></div></div>;
}

export default App;
