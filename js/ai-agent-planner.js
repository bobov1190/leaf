// Gives the in-app AI agent access to the Planner (same tools as the MCP server).
(function () {
    'use strict';
    const NAMES = ['list_tasks', 'add_task', 'complete_task', 'update_task'];
    const WORDS = /таск|задач|планер|заплан|напомни|дела на|что (у меня )?на (сегодня|завтра|неделю)|\btasks?\b|\btodos?\b|planner|remind me/i;

    const intent = window.isAgentIntent;
    window.isAgentIntent = msg => WORDS.test(msg) || intent(msg);

    const prompt = window.buildAgentSystemPrompt;
    window.buildAgentSystemPrompt = () => prompt() +
        `\nYou also manage the user's Planner (tasks and events) with list_tasks, add_task, complete_task, update_task. ` +
        `Today is ${new Date().toLocaleDateString('en-CA')} (${new Date().toLocaleDateString('en-US', { weekday: 'long' })}). ` +
        `Call list_tasks first to get ids. Reply in the user's language.\n`;

    const run = window.executeAgentTool;
    window.executeAgentTool = async (name, args) =>
        NAMES.includes(name) ? window.Planner.runTool(name, args) : run(name, args);

    // Loaded lazily by module-loader.js, after the Planner module
    for (const t of window.Planner?.taskTools || []) {
        AGENT_TOOLS.push({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } });
    }
})();
