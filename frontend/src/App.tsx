import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { AppProvider, useApp } from "./context";
import Layout from "./components/Layout";
import { Loading, ToastProvider } from "./components/ui";
import Account from "./pages/Account";
import Alerts from "./pages/Alerts";
import AssetDetail from "./pages/AssetDetail";
import AssetNew from "./pages/AssetNew";
import Assets from "./pages/Assets";
import Assistant from "./pages/Assistant";
import Competitive from "./pages/Competitive";
import DataHub from "./pages/DataHub";
import Documents from "./pages/Documents";
import HistoryPage from "./pages/HistoryPage";
import Home from "./pages/Home";
import HowTo from "./pages/HowTo";
import Import from "./pages/Import";
import Login from "./pages/Login";
import Market from "./pages/Market";
import Monitoring from "./pages/Monitoring";
import Pipeline from "./pages/Pipeline";
import Radar from "./pages/Radar";
import Strategy from "./pages/Strategy";
import Training from "./pages/Training";
import Users from "./pages/Users";

function Gate() {
  const { user, loading, meta } = useApp();
  if (loading) return <div className="section"><Loading /></div>;
  if (!user) return <Login />;
  if (user.must_change_password) return <Account forced />;
  if (!meta) return <div className="section"><Loading /></div>;
  const admin = user.role === "admin";
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/assistente" element={<Assistant />} />
        <Route path="/pipeline" element={<Pipeline />} />
        <Route path="/ativos" element={<Assets />} />
        <Route path="/ativos/novo" element={<AssetNew />} />
        <Route path="/ativos/:id" element={<AssetDetail />} />
        <Route path="/radar" element={<Radar />} />
        <Route path="/estrategia" element={<Strategy />} />
        <Route path="/inteligencia" element={<Competitive />} />
        <Route path="/mercado" element={<Market />} />
        <Route path="/monitoramento" element={<Monitoring />} />
        <Route path="/central-de-dados" element={<DataHub />} />
        <Route path="/documentos" element={<Documents />} />
        <Route path="/importar" element={<Import />} />
        <Route path="/alertas" element={<Alerts />} />
        <Route path="/historico" element={<HistoryPage />} />
        <Route path="/como-usar" element={<HowTo />} />
        <Route path="/conta" element={<Account />} />
        <Route path="/treinamento" element={admin ? <Training /> : <Navigate to="/" replace />} />
        <Route path="/usuarios" element={admin ? <Users /> : <Navigate to="/" replace />} />
        <Route path="*" element={<div className="section"><div className="wrap stack"><h1 className="h1">Página não encontrada</h1><Link to="/">Voltar ao início</Link></div></div>} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppProvider>
          <Gate />
        </AppProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
