import LabAgent from '@moleculer/lab';

module.exports = {
    mixins: [LabAgent.AgentService],
    settings: {
        token: "test", 
        apiKey: "" 
    }
};