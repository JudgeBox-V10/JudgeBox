import { BrowserRouter, Navigate, Route, Routes, Link, useLocation } from "react-router-dom";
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
import InstructorSubmissionsPage from "./pages/InstructorSubmissionsPage.jsx";
function ProtectedLayout(){const {user,loading}=useAuth();const location=useLocation();if(loading)return <LoadingState label="Restoring your JudgeBox session…"/>;if(!user)return <Navigate to="/login" replace state={{from:location.pathname+location.search}}/>;return <AppLayout/>;}
function GuestOnly({children}){const {user,loading}=useAuth();const location=useLocation();if(loading)return <LoadingState label="Restoring your JudgeBox session…"/>;if(user)return <Navigate to={location.state?.from || "/"} replace/>;return children;}
function StudentOnly({children}){const {user}=useAuth();return user?.role==="student"?children:<Navigate to="/" replace/>;}
function NonGuestStudentOnly({children}){const {user}=useAuth();return user?.role==="student"&&!user.demo?children:<Navigate to="/" replace/>;}
function ProblemManagementPage(){const {user}=useAuth();const location=useLocation();return user?.role==="instructor"?<main className="page-main"><ProblemManagement role="instructor" key={location.search} initialCreate={new URLSearchParams(location.search).get("create")==="1"}/></main>:<Navigate to="/" replace/>;}
function InstructorOnly({children}){const {user}=useAuth();return user?.role==="instructor"?children:<Navigate to="/" replace/>;}
export function AppRoutes(){return <Routes><Route path="/login" element={<GuestOnly><LoginPage/></GuestOnly>}/><Route path="/instructor/login" element={<GuestOnly><LoginPage instructor/></GuestOnly>}/><Route path="/register" element={<GuestOnly><RegisterPage/></GuestOnly>}/><Route element={<ProtectedLayout/>}><Route path="/" element={<DashboardPage/>}/><Route path="/leaderboard" element={<NonGuestStudentOnly><LeaderboardPage/></NonGuestStudentOnly>}/><Route path="/history" element={<StudentOnly><SubmissionHistoryPage/></StudentOnly>}/><Route path="/submissions/:id/details" element={<StudentOnly><SubmissionDetailPage/></StudentOnly>}/><Route path="/submissions/:id" element={<StudentOnly><SubmissionPage/></StudentOnly>}/><Route path="/problems" element={<ProblemManagementPage/>}/><Route path="/instructor/submissions" element={<InstructorOnly><InstructorSubmissionsPage/></InstructorOnly>}/><Route path="/instructor/submissions/:id" element={<InstructorOnly><InstructorSubmissionsPage/></InstructorOnly>}/><Route path="/analytics" element={<InstructorOnly><AnalyticsPage/></InstructorOnly>}/></Route><Route path="*" element={<main className="page-shell"><section className="state-card"><p className="eyebrow">404 · PAGE NOT FOUND</p><h1>This page wandered off.</h1><p>Check the address, or return to your workspace.</p><Link className="button button-primary" to="/">Go to dashboard</Link></section></main>}/></Routes>;}
export default function App(){return <AuthProvider><BrowserRouter><AppRoutes/></BrowserRouter></AuthProvider>;}
