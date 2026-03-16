// src/navigation/RootNavigator.js
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as React from 'react';

import CustomerHomeScreen from '../screens/CustomerHomeScreen';
import CustomerRequestsScreen from '../screens/CustomerRequestsScreen';
import CustomerRequirementsScreen from '../screens/CustomerRequirementsScreen';
import ItemDetailsScreen from '../screens/ItemDetailsScreen';
import ItemsListScreen from '../screens/ItemsListScreen';
import LocationPickerScreen from '../screens/LocationPickerScreen';
import LoginScreen from '../screens/LoginScreen';
import NgoItemsListScreen from '../screens/NgoItemsListScreen';
import PartnerHomeScreen from '../screens/PartnerHomeScreen';
import PartnerItemsScreen from '../screens/PartnerItemsScreen';
import PartnerRequestsScreen from '../screens/PartnerRequestsScreen';
import RequestStatusScreen from '../screens/RequestStatusScreen';
import RouteScreen from '../screens/RouteScreen';
import SignupScreen from '../screens/SignupScreen';

const Stack = createNativeStackNavigator();

const RootNavigator = () => {
  return (
    <Stack.Navigator initialRouteName="Login">

      {/* Auth */}
      <Stack.Screen name="Login"    component={LoginScreen} />
      <Stack.Screen name="Signup"   component={SignupScreen} />
      <Stack.Screen
        name="LocationPicker"
        component={LocationPickerScreen}
        options={{ title: 'Pick Location' }}
      />

      {/* Customer */}
      <Stack.Screen
        name="CustomerHome"
        component={CustomerHomeScreen}
        options={{ title: 'Customer' }}
      />
      <Stack.Screen
        name="CustomerRequirements"
        component={CustomerRequirementsScreen}
        options={{ title: 'Post Requirement' }}
      />
      <Stack.Screen
        name="CustomerRequests"
        component={CustomerRequestsScreen}
        options={{ title: 'My Requests' }}
      />
      <Stack.Screen
        name="NgoItemsList"
        component={NgoItemsListScreen}
        options={{ title: 'Nearby NGOs' }}
      />

      {/* Partner */}
      <Stack.Screen
        name="PartnerHome"
        component={PartnerHomeScreen}
        options={{ title: 'Partner' }}
      />
      <Stack.Screen
        name="PartnerItems"
        component={PartnerItemsScreen}
        options={{ title: 'Post Item' }}
      />
      <Stack.Screen
        name="PartnerRequests"
        component={PartnerRequestsScreen}
        options={{ title: 'Requests' }}
      />

      {/* Shared */}
      <Stack.Screen
        name="ItemsList"
        component={ItemsListScreen}
        options={{ title: 'Items / Requirements' }}
      />
      <Stack.Screen
        name="ItemDetails"
        component={ItemDetailsScreen}
        options={{ title: 'Item Details' }}
      />
      <Stack.Screen
        name="RouteScreen"
        component={RouteScreen}
        options={{ title: 'Route' }}
      />
      <Stack.Screen
        name="RequestStatusScreen"
        component={RequestStatusScreen}
        options={{ title: 'Finding Partner...' }}
      />

    </Stack.Navigator>
  );
};

export default RootNavigator;