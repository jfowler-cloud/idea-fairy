/// <reference types="vite/client" />
export const amplifyConfig = {
  Auth: {
    Cognito: {
      userPoolId: import.meta.env.VITE_USER_POOL_ID || 'us-east-1_XXXXXXXXX',
      userPoolClientId: import.meta.env.VITE_USER_POOL_CLIENT_ID || 'XXXXXXXXXXXXXXXXXXXXXXXXXX',
      identityPoolId: import.meta.env.VITE_IDENTITY_POOL_ID || 'us-east-1:XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX',
      loginWith: { email: true },
      signUpVerificationMethod: 'code' as const,
      userAttributes: { email: { required: true } },
      allowGuestAccess: false,
      passwordFormat: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireNumbers: true,
        requireSpecialCharacters: false,
      },
    },
  },
}

export const awsConfig = {
  region: import.meta.env.VITE_AWS_REGION || 'us-east-1',
  tables: {
    ideas: import.meta.env.VITE_IDEAS_TABLE || 'IF-Ideas',
    leadershipContext: import.meta.env.VITE_LEADERSHIP_CONTEXT_TABLE || 'IF-LeadershipContext',
    scoringHistory: import.meta.env.VITE_SCORING_HISTORY_TABLE || 'IF-ScoringHistory',
  },
  functions: {
    submitIdea: import.meta.env.VITE_SUBMIT_IDEA_FN || 'IF-SubmitIdea',
    getComments: import.meta.env.VITE_GET_COMMENTS_FN || 'IF-GetComments',
    updateIdea: import.meta.env.VITE_UPDATE_IDEA_FN || 'IF-UpdateIdea',
    updateContext: import.meta.env.VITE_UPDATE_CONTEXT_FN || 'IF-UpdateContext',
  },
}
