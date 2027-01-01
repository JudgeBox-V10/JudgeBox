import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App.jsx";
import { AuthProvider } from "../src/context/AuthContext.jsx";

const problem = {id:"11111111-1111-4111-8111-111111111111",title:"Sum of Two Numbers",description:"Add two integers.",status:"PUBLISHED",difficulty:"Easy",sample:{input:"2 3",output:"5"}};
const submission = {id:"22222222-2222-4222-8222-222222222222",problemTitle:problem.title,studentName:"Guest 123",status:"COMPLETED",verdict:"AC",submittedAt:"2026-01-01T00:00:00Z"};
let enabled, user, fetchMock;
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
beforeEach(()=>{
  enabled=true; user=null;
  fetchMock=vi.fn(async (path,options={})=>{
    const url=new URL(path,"http://localhost");
    if (url.pathname==="/api/auth/me") return user?response({user}):response({},401);
    if (url.pathname==="/api/auth/demo" && options.method==="POST") {
      const {role}=JSON.parse(options.body);
      user={id:role,name:role==="student"?"Guest 123":"Demo instructor",role,demo:true};
      return response({user},201);
    }
    if (url.pathname==="/api/auth/demo") return response({enabled});
    if (url.pathname==="/api/problems") return response({problems:[problem]});
    if (url.pathname==="/api/auth/logout") {user=null;return response({});}
    if (url.pathname==="/api/instructor/starter-problems") return response({added:0,total:6});
    if (url.pathname==="/api/instructor/submissions") return response({submissions:[submission],pagination:{page:1,total:1,totalPages:1}});
    if (url.pathname==="/api/instructor/submissions/"+submission.id) return response({submission:{...submission,sourceCode:"int main() { return 0; }",summary:{passedTests:5,totalTests:5,maxExecutionTimeMs:2,maxMemoryBytes:1024},testResults:[{test:1,hidden:false,verdict:"AC"},{test:2,hidden:true,verdict:"AC"}]}});
    return response({},404);
  });
  vi.stubGlobal("fetch",fetchMock);
});
afterEach(()=>vi.unstubAllGlobals());
const mount=path=>render(<MemoryRouter initialEntries={[path]}><AuthProvider><AppRoutes/></AuthProvider></MemoryRouter>);

it("lets a teacher open a password-free guest workspace and then switch to instructor review",async()=>{
  mount("/login");
  fireEvent.click(await screen.findByRole("button",{name:/Continue as guest student/}));
  expect(await screen.findByRole("link",{name:"Solve Sum of Two Numbers"})).toBeTruthy();
  expect(screen.getByText("Local demo · Guest student")).toBeTruthy();
  expect(screen.queryByRole("link",{name:"Leaderboard"})).toBeNull();
  expect(fetchMock.mock.calls.some(([url])=>url.includes("/api/problems?view=demo"))).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Exit demo"}));
  fireEvent.click(await screen.findByRole("button",{name:/Open demo instructor workspace/}));
  expect(await screen.findByRole("heading",{name:"Manage your classroom"})).toBeTruthy();
  const nav=screen.getByRole("navigation",{name:"Instructor navigation"});
  fireEvent.click(within(nav).getByRole("link",{name:"Submission review"}));
  fireEvent.click(await screen.findByRole("link",{name:/Review code/}));
  expect(await screen.findByText("int main() { return 0; }")).toBeTruthy();
  expect(screen.getByText("5 / 5")).toBeTruthy();
  expect(screen.getByText("Hidden test 2")).toBeTruthy();
  fireEvent.click(within(nav).getByRole("link",{name:"Problem management"}));
  fireEvent.click(await screen.findByRole("button",{name:"Load starter problems"}));
  await waitFor(()=>expect(fetchMock.mock.calls.some(([url,opts])=>url.endsWith("/starter-problems")&&opts.method==="POST")).toBe(true));
});

it("shows a separate instructor sign-in and hides demo entry on public deployments",async()=>{
  enabled=false;
  mount("/instructor/login");
  expect(await screen.findByRole("heading",{name:"Instructor portal"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Sign in as instructor"})).toBeTruthy();
  await waitFor(()=>expect(fetchMock.mock.calls.some(([url])=>url.endsWith("/auth/demo"))).toBe(true));
  expect(screen.queryByRole("button",{name:/Continue as guest student/})).toBeNull();
});
