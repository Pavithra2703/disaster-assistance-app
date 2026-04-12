import { useEffect } from 'react';
 
import RootNavigator       from './src/navigation/RootNavigator';
import { purgeStaleEntries } from './src/utils/offlineQueue';
 
export default function App() {
 
    useEffect(() => {
        purgeStaleEntries();
    }, []);
 
    return <RootNavigator />;
}