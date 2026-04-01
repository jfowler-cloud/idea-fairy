/**
 * Tests for config/amplify.ts — verifies config shape and env var fallbacks.
 */
import { describe, it, expect } from 'vitest'
import { amplifyConfig, awsConfig } from '../config/amplify'

describe('amplifyConfig', () => {
  it('has Cognito auth config', () => {
    expect(amplifyConfig.Auth.Cognito).toBeDefined()
    expect(amplifyConfig.Auth.Cognito.loginWith.email).toBe(true)
    expect(amplifyConfig.Auth.Cognito.allowGuestAccess).toBe(false)
    expect(amplifyConfig.Auth.Cognito.signUpVerificationMethod).toBe('code')
  })

  it('falls back to placeholder values when env vars are absent', () => {
    expect(amplifyConfig.Auth.Cognito.userPoolId).toBeTruthy()
    expect(amplifyConfig.Auth.Cognito.userPoolClientId).toBeTruthy()
    expect(amplifyConfig.Auth.Cognito.identityPoolId).toBeTruthy()
  })

  it('has correct password format requirements', () => {
    const { passwordFormat } = amplifyConfig.Auth.Cognito
    expect(passwordFormat.minLength).toBe(8)
    expect(passwordFormat.requireLowercase).toBe(true)
    expect(passwordFormat.requireUppercase).toBe(true)
    expect(passwordFormat.requireNumbers).toBe(true)
    expect(passwordFormat.requireSpecialCharacters).toBe(false)
  })
})

describe('awsConfig', () => {
  it('has region', () => {
    expect(awsConfig.region).toBeTruthy()
  })

  it('has all table names', () => {
    expect(awsConfig.tables.ideas).toBeTruthy()
    expect(awsConfig.tables.leadershipContext).toBeTruthy()
    expect(awsConfig.tables.scoringHistory).toBeTruthy()
  })

  it('has all function names', () => {
    expect(awsConfig.functions.submitIdea).toBeTruthy()
    expect(awsConfig.functions.getComments).toBeTruthy()
    expect(awsConfig.functions.updateIdea).toBeTruthy()
    expect(awsConfig.functions.updateContext).toBeTruthy()
  })

  it('falls back to default table names', () => {
    expect(awsConfig.tables.ideas).toBe('IF-Ideas')
    expect(awsConfig.tables.leadershipContext).toBe('IF-LeadershipContext')
    expect(awsConfig.tables.scoringHistory).toBe('IF-ScoringHistory')
  })

  it('falls back to default function names', () => {
    expect(awsConfig.functions.submitIdea).toBe('IF-SubmitIdea')
    expect(awsConfig.functions.getComments).toBe('IF-GetComments')
    expect(awsConfig.functions.updateIdea).toBe('IF-UpdateIdea')
    expect(awsConfig.functions.updateContext).toBe('IF-UpdateContext')
  })
})
