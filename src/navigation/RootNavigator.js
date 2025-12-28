// src/navigation/RootNavigator.js
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as React from 'react';

import CustomerRequestsScreen from '../screens/CustomerRequestsScreen';
import LocationPickerScreen from '../screens/LocationPickerScreen';
import LoginScreen from '../screens/LoginScreen';
import PartnerRequestsScreen from '../screens/PartnerRequestsScreen';
import SignupScreen from '../screens/SignupScreen';

import CustomerHomeScreen from '../screens/CustomerHomeScreen';
import CustomerRequirementsScreen from '../screens/CustomerRequirementsScreen';
import ItemDetailsScreen from '../screens/ItemDetailsScreen';
import ItemsListScreen from '../screens/ItemsListScreen';
import NgoItemsListScreen from '../screens/NgoItemsListScreen';
import PartnerHomeScreen from '../screens/PartnerHomeScreen';
import PartnerItemsScreen from '../screens/PartnerItemsScreen';
import RouteScreen from '../screens/RouteScreen';

const Stack = createNativeStackNavigator();

const RootNavigator = () => {
  return (
    <Stack.Navigator initialRouteName="Login">
      {/* Auth */}
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Signup" component={SignupScreen} />
      <Stack.Screen
        name="LocationPicker"
        component={LocationPickerScreen}
        options={{ title: 'Pick Location' }}
      />

      {/* After login – customer */}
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
        name="NgoItemsList"
        component={NgoItemsListScreen}
        options={{ title: 'Nearby NGOs' }}
      />

      {/* After login – partner */}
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
      

      {/* Shared list + details + route */}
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
  name="CustomerRequests"
  component={CustomerRequestsScreen}
  options={{ title: 'My Requests' }}
/>
<Stack.Screen
  name="PartnerRequests"
  component={PartnerRequestsScreen}
  options={{ title: 'Requests' }}
/>
    </Stack.Navigator>
  );
};

export default RootNavigator;
