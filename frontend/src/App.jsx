import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import AppLayout from "./components/AppLayout.jsx";
import LoadingState from "./components/LoadingState.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import SubmissionPage from "./pages/SubmissionPage.jsx";
import LeaderboardPage from "./pages/LeaderboardPage.jsx";
import SubmissionHistoryPage from "./pages/SubmissionHistoryPage.jsx";
import SubmissionDetailPage from "./pages/SubmissionDetailPage.jsx";
import ProblemManagement from "./components/ProblemManagement.jsx";
import AnalyticsPage from "./pages/AnalyticsPage.jsx";
function ProtectedLayout(){const {user,loading}=useAuth();if(loading)return <LoadingState label="Restoring your JudgeBox session…"/>;if(!user)return <Navigate to="/login" replace state={{from:window.location.pathname}}/>;return <AppLayout/>;}
function GuestOnly({children}){const {user,loading}=useAuth();if(loading)return <LoadingState label="Restoring your JudgeBox session…"/>;if(user)return <Navigate to="/" replace/>;return children;}
function StudentOnly({children}){const {user}=useAuth();return user?.role==="student"?children:<Navigate to="/" replace/>;}
function ProblemManagementPage(){const {user}=useAuth();return user?.role==="instructor"?<ProblemManagement role="instructor"/>:<Navigate to="/" replace/>;}
function InstructorOnly({children}){const {user}=useAuth();return user?.role==="instructor"?children:<Navigate to="/" replace/>;}
export function AppRoutes(){return <Routes><Route path="/login" element={<GuestOnly><LoginPage/></GuestOnly>}/><Route path="/register" element={<GuestOnly><RegisterPage/></GuestOnly>}/><Route element={<ProtectedLayout/>}><Route path="/" element={<DashboardPage/>}/><Route path="/leaderboard" element={<StudentOnly><LeaderboardPage/></StudentOnly>}/><Route path="/history" element={<StudentOnly><SubmissionHistoryPage/></StudentOnly>}/><Route path="/submissions/:id/details" element={<StudentOnly><SubmissionDetailPage/></StudentOnly>}/><Route path="/submissions/:id" element={<SubmissionPage/>}/><Route path="/problems" element={<ProblemManagementPage/>}/><Route path="/analytics" element={<InstructorOnly><AnalyticsPage/></InstructorOnly>}/></Route><Route path="*" element={<main className="page-shell"><section className="state-card"><p className="eyebrow">404 · PAGE NOT FOUND</p><h1>This page wandered off.</h1><p>Check the address, or return to your workspace.</p><a className="button button-primary" href="/">Go to dashboard</a></section></main>}/></Routes>;}
export default function App(){return <AuthProvider><BrowserRouter><AppRoutes/></BrowserRouter></AuthProvider>;}
