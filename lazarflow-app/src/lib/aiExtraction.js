import apiClient from './apiClient';

/**
 * Extract team names from text using AI backend
 * @param {string} text - Unstructured text containing team names
 * @returns {Promise<Array>} Array of team objects with name property
 */
export const extractTeamsFromText = async (text) => {

    try {
        const response = await apiClient.post('/api/ai/extract-teams', { text });

        const teams = response.data.teams || response.data;

        if (teams && Array.isArray(teams)) {

            // Map to consistent format { name: "Team Name", members: [] }
            return teams.map(team => {
                if (typeof team === 'string') {
                    return { name: team, members: [] };
                } else if (typeof team === 'object' && team !== null) {
                    return {
                        name: team.team_name || team.name || '',
                        members: []
                    };
                }
                return { name: String(team), members: [] };
            });
        } else {
            throw new Error('Invalid response format: teams not found');
        }
    } catch (error) {
        throw error;
    }
};
