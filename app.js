const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const state = {
    tasks: [], 
    schedule: [], 
    stats: null,
};


function renderTasks() {
    const tbody = $("#tasks-table tbody");
    tbody.innerHTML = "";
    state.tasks.forEach((t, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
        <td>${t.pid}</td>
        <td>${t.arrival}</td>
        <td>${t.burst}</td>
        <td>${t.priority ?? "-"}</td>
        <td><button class="inline" data-idx="${idx}">Delete</button></td>
    `;
    tbody.appendChild(tr);
    });
    tbody.querySelectorAll("button.inline").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const i = +e.currentTarget.getAttribute("data-idx");
            state.tasks.splice(i,1);
            renderTasks();
        });
    });
}


function hookControls() {
    $("#task-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const pid = $("#pid").value.trim() || `P${state.tasks.length+1}`;
        const arrival = parseInt($("#arrival").value,10);
        const burst = parseInt($("#burst").value,10);
        const priInput = $("#priority").value;
        const priority = priInput === "" ? undefined : parseInt(priInput,10);

        if (burst <= 0) return alert("Burst must be >= 1");
        if (arrival < 0) return alert("Arrival must be >= 0");

        if (state.tasks.some(t => t.pid === pid)) {
            return alert("PID already exists. Use a unique Process ID.");
        }

        state.tasks.push({ pid, arrival, burst, priority });
        $("#task-form").reset();
        $("#pid").value = `P${state.tasks.length+1}`;
        $("#arrival").value = 0;
        $("#burst").value = 5;
        $("#priority").value = 1;
        renderTasks();
    });

    $("#btn-clear").addEventListener("click", () => {
    state.tasks = [];
    renderTasks();
    });

    $("#btn-sample").addEventListener("click", () => {
    state.tasks = [
        { pid: "P1", arrival: 0, burst: 7, priority: 2 },
        { pid: "P2", arrival: 2, burst: 4, priority: 1 },
        { pid: "P3", arrival: 4, burst: 1, priority: 3 },
        { pid: "P4", arrival: 5, burst: 4, priority: 2 },
    ];
    renderTasks();
    });

    $("#btn-export").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state.tasks, null, 2)], {type:"application/json"});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "tasks.json";
        a.click();
    });

    $("#btn-import").addEventListener("click", () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "application/json";
    inp.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const arr = JSON.parse(reader.result);
                if (!Array.isArray(arr)) throw new Error("Invalid JSON");
                for (const t of arr) {
                    if (typeof t.pid !== "string" || typeof t.arrival !== "number" || typeof t.burst !== "number") {
                        throw new Error("Invalid task format");
                    }
                }
                state.tasks = arr;
                renderTasks();
            } catch (err) {
                alert("Import failed: " + err.message);
            }
        };
        reader.readAsText(file);
    };
    inp.click();
    });

    $("#algo").addEventListener("change", () => {
    const algo = $("#algo").value;
    $("#quantum-row").style.display = algo === "RR" ? "flex" : "none";
    });

    $("#btn-run").addEventListener("click", runScheduler);
    $("#btn-reset").addEventListener("click", () => {
    state.schedule = []; state.stats = null;
    drawGantt([], {}); renderResults();
    });
    }

    // ---------- Algorithms ----------
    function deepClone(o){ return JSON.parse(JSON.stringify(o)); }

    function runScheduler() {
    const tasks = deepClone(state.tasks);
    if (tasks.length === 0) return alert("Add some tasks first.");
    const algo = $("#algo").value;
    let result;

    switch (algo) {
    case "FCFS": result = scheduleFCFS(tasks); break;
    case "SJF": result = scheduleSJF(tasks, false); break;
    case "SRTF": result = scheduleSJF(tasks, true); break;
    case "PRIORITY": result = schedulePriority(tasks, false); break;
    case "PRIORITY_PRE": result = schedulePriority(tasks, true); break;
    case "RR": {
        const q = parseInt($("#quantum").value,10);
        if (!(q > 0)) return alert("Quantum must be >= 1");
        result = scheduleRR(tasks, q);
        break;
    }
    default: return;
    }

    state.schedule = result.schedule;
    state.stats = result.stats;
    drawGantt(state.schedule, result.colors);
    renderResults();
}


function computeStats(tasks, schedule) {
    const firstArrival = Math.min(...tasks.map(t => t.arrival));
    const lastEnd = Math.max(...schedule.map(s => s.end));
    const busyTime = schedule.reduce((acc,seg) => acc + (seg.end - seg.start), 0);

    const map = new Map();
    tasks.forEach(t => {
        map.set(t.pid, {
            pid: t.pid, arrival: t.arrival, burst: t.burst, priority: t.priority,
            start: null, completion: null, turnaround: null, waiting: null, response: null
        });
    });


    for (const seg of schedule) {
        const row = map.get(seg.pid);
        if (row.start === null || seg.start < row.start) row.start = seg.start;
        if (row.completion === null || seg.end > row.completion) row.completion = seg.end;
    }


    let sumTAT=0, sumWT=0, sumRT=0;
    for (const row of map.values()) {
        row.turnaround = row.completion - row.arrival;
        row.waiting = row.turnaround - row.burst;
        row.response = row.start - row.arrival;
        sumTAT += row.turnaround;
        sumWT += row.waiting;
        sumRT += row.response;
    }

    const avgTAT = +(sumTAT / tasks.length).toFixed(2);
    const avgWT = +(sumWT / tasks.length).toFixed(2);
    const avgRT = +(sumRT / tasks.length).toFixed(2);
    const makespan = lastEnd - firstArrival;
    const cpuUtil = +(100 * (busyTime / makespan)).toFixed(2);
    const throughput = +(tasks.length / makespan).toFixed(3);

    return {
        perTask: Array.from(map.values()).sort((a,b)=>a.pid.localeCompare(b.pid)),
        summary: { avgTAT, avgWT, avgRT, cpuUtil, throughput, start:firstArrival, end:lastEnd, busyTime, makespan }
    };
}


function scheduleFCFS(tasks) {
    tasks.sort((a,b)=> a.arrival === b.arrival ? a.pid.localeCompare(b.pid) : a.arrival - b.arrival);
    let time = 0;
    const schedule = [];
    for (const t of tasks) {
        if (time < t.arrival) time = t.arrival;
        schedule.push({ pid: t.pid, start: time, end: time + t.burst });
        time += t.burst;
    }
    return finalize(tasks, schedule);
}


function scheduleSJF(tasks, preemptive=false) {
    tasks.sort((a,b)=> a.arrival - b.arrival);
    const n = tasks.length;
    const rem = Object.fromEntries(tasks.map(t => [t.pid, t.burst]));
    const schedule = [];
    let time = Math.min(...tasks.map(t=>t.arrival));
    const done = new Set();
    let current = null;
    let lastSwitchTime = time;

    while (done.size < n) {
        const ready = tasks.filter(t => t.arrival <= time && !done.has(t.pid) && rem[t.pid] > 0);
        if (ready.length === 0) { time++; continue; }

        let chosen;
        if (preemptive) {
            chosen = ready.sort((a,b)=> rem[a.pid] - rem[b.pid] || a.arrival - b.arrival || a.pid.localeCompare(b.pid))[0];
        } else {
            chosen = ready.sort((a,b)=> a.burst - b.burst || a.arrival - b.arrival || a.pid.localeCompare(b.pid))[0];
        }

        if (current?.pid !== chosen.pid) {
            if (current) schedule.push({ pid: current.pid, start: lastSwitchTime, end: time });
            current = chosen;
            lastSwitchTime = time;
        }

        if (preemptive) {
            rem[chosen.pid]--;
            time++;
            if (rem[chosen.pid] === 0) {
                done.add(chosen.pid);
                schedule.push({ pid: chosen.pid, start: lastSwitchTime, end: time });
                current = null;
            }
        } else {
            time += rem[chosen.pid];
            rem[chosen.pid] = 0;
            done.add(chosen.pid);
            schedule.push({ pid: chosen.pid, start: lastSwitchTime, end: time });
            current = null;
        }
    }
    return finalize(tasks, schedule);
}


function schedulePriority(tasks, preemptive=false) {
    tasks.sort((a,b)=> a.arrival - b.arrival);
    const n = tasks.length;
    const rem = Object.fromEntries(tasks.map(t => [t.pid, t.burst]));
    const schedule = [];
    let time = Math.min(...tasks.map(t=>t.arrival));
    const done = new Set();
    let current = null;
    let lastSwitchTime = time;

    while (done.size < n) {
        const ready = tasks.filter(t => t.arrival <= time && !done.has(t.pid) && rem[t.pid] > 0);
        if (ready.length === 0) { time++; continue; }

        let chosen;
        if (preemptive) {
            chosen = ready.sort((a,b)=> (a.priority??Infinity) - (b.priority??Infinity) || a.arrival - b.arrival || a.pid.localeCompare(b.pid))[0];
        } else {
            chosen = ready.sort((a,b)=> (a.priority??Infinity) - (b.priority??Infinity) || a.arrival - b.arrival || a.pid.localeCompare(b.pid))[0];
        }

        if (current?.pid !== chosen.pid) {
            if (current) schedule.push({ pid: current.pid, start: lastSwitchTime, end: time });
            current = chosen;
            lastSwitchTime = time;
        }

        if (preemptive) {
            rem[chosen.pid]--;
            time++;
            if (rem[chosen.pid] === 0) {
                done.add(chosen.pid);
                schedule.push({ pid: chosen.pid, start: lastSwitchTime, end: time });
                current = null;
            }
        } else {
            time += rem[chosen.pid];
            rem[chosen.pid] = 0;
            done.add(chosen.pid);
            schedule.push({ pid: chosen.pid, start: lastSwitchTime, end: time });
            current = null;
        }
    }
    return finalize(tasks, schedule);
}


function scheduleRR(tasks, q) {
    tasks.sort((a,b)=> a.arrival - b.arrival);
    const rem = Object.fromEntries(tasks.map(t => [t.pid, t.burst]));
    const schedule = [];
    const queue = [];
    let time = Math.min(...tasks.map(t=>t.arrival));
    let i = 0; // next task to arrive index

    function enqueueArrivals() {
        while (i < tasks.length && tasks[i].arrival <= time) {
            queue.push(tasks[i]); i++;
        }
    }

    enqueueArrivals();
    while (queue.length > 0 || i < tasks.length) {
        if (queue.length === 0) {
            time = Math.max(time, tasks[i].arrival);
            enqueueArrivals();
            continue;
        }
        const t = queue.shift();
        const run = Math.min(q, rem[t.pid]);
        const start = time;
        const end = time + run;
        schedule.push({ pid: t.pid, start, end });
        rem[t.pid] -= run;
        time = end;

        enqueueArrivals();
        if (rem[t.pid] > 0) queue.push(t);
    }
    return finalize(tasks, schedule);
}


function finalize(tasks, schedule) {
    const merged = [];
    for (const seg of schedule) {
        const last = merged[merged.length-1];
        if (last && last.pid === seg.pid && last.end === seg.start) {
            last.end = seg.end;
        } else {
            merged.push({...seg});
        }
    }


    const colors = {};
    const palette = [
    "#7c5cff", "#2dd4bf", "#f59e0b", "#ef4444", "#22c55e",
    "#60a5fa", "#e879f9", "#14b8a6", "#a3e635", "#fb7185",
    "#8b5cf6", "#f472b6", "#93c5fd", "#34d399", "#fbbf24"
    ];
    let ci = 0;
    for (const t of tasks) {
        colors[t.pid] = palette[ci % palette.length];
        ci++;
    }

    const stats = computeStats(tasks, merged);
    return { schedule: merged, stats, colors };
}

function drawGantt(schedule, colors) {
    const canvas = $("#gantt");
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0,0,canvas.width,canvas.height);

    if (!schedule || schedule.length === 0) {
        ctx.font = "14px system-ui";
        ctx.fillStyle = "#9aa0aa";
        ctx.fillText("Run an algorithm to see the schedule timeline.", 14, 30);
        $("#legend").innerHTML = "";
        return;
    }

    const minT = Math.min(...schedule.map(s=>s.start));
    const maxT = Math.max(...schedule.map(s=>s.end));
    const span = maxT - minT;
    const padding = 40;
    const chartW = canvas.width - padding*2;
    const chartH = 80;
    const y = 60;

    ctx.strokeStyle = "#2a2f3a";
    ctx.beginPath();
    ctx.moveTo(padding, y+chartH);
    ctx.lineTo(padding+chartW, y+chartH);
    ctx.stroke();

    ctx.font = "12px system-ui";
    ctx.fillStyle = "#9aa0aa";
    for (let t = minT; t <= maxT; t++) {
        const x = padding + (chartW * (t - minT) / span);
        ctx.beginPath();
        ctx.moveTo(x, y+chartH);
        ctx.lineTo(x, y+chartH+6);
        ctx.strokeStyle = "#2a2f3a";
        ctx.stroke();
        ctx.fillText(String(t), x-3, y+chartH+18);
    }


    for (const seg of schedule) {
        const x1 = padding + (chartW * (seg.start - minT) / span);
        const x2 = padding + (chartW * (seg.end - minT) / span);
        const w = Math.max(1, x2 - x1);
        ctx.fillStyle = colors[seg.pid] || "#7c5cff";
        ctx.fillRect(x1, y, w, chartH);
        ctx.strokeStyle = "#00000022";
        ctx.strokeRect(x1, y, w, chartH);


        ctx.fillStyle = "#0f1115";
        ctx.font = "bold 12px system-ui";
        const label = `${seg.pid} (${seg.end - seg.start})`;
        const textW = ctx.measureText(label).width;
        if (textW < w - 6) {
            ctx.fillText(label, x1 + 4, y + 18);
        }
    }

    const legend = $("#legend");
    legend.innerHTML = "";
    const seen = new Set();
    for (const seg of schedule) {
        if (seen.has(seg.pid)) continue;
        seen.add(seg.pid);
        const item = document.createElement("div");
        item.className = "item";
        item.innerHTML = `<span class="swatch" style="background:${colors[seg.pid]}"></span>${seg.pid}`;
        legend.appendChild(item);
    }
}

function renderResults() {
    const results = $("#results");
    const tbody = $("#metrics-table tbody");
    tbody.innerHTML = "";

    if (!state.stats) {
        results.textContent = "No results yet.";
        return;
    }
    const { perTask, summary } = state.stats;
    results.innerHTML = `
    <span class="badge">Avg TAT: <b>${summary.avgTAT}</b></span>
    <span class="badge">Avg Waiting: <b>${summary.avgWT}</b></span>
    <span class="badge">Avg Response: <b>${summary.avgRT}</b></span>
    <span class="badge">CPU Utilization: <b>${summary.cpuUtil}%</b></span>
    <span class="badge">Throughput: <b>${summary.throughput}/time</b></span>
    `;

    for (const r of perTask) {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${r.pid}</td>
            <td>${r.arrival}</td>
            <td>${r.burst}</td>
            <td>${r.start}</td>
            <td>${r.completion}</td>
            <td>${r.turnaround}</td>
            <td>${r.waiting}</td>
            <td>${r.response}</td>
        `;
        tbody.appendChild(tr);
    }
}


function boot() {
    $("#pid").value = "P1";
    $("#arrival").value = 0;
    $("#burst").value = 5;
    $("#priority").value = 1;
    hookControls();
    renderTasks();
    drawGantt([], {});
}
document.addEventListener("DOMContentLoaded", boot);